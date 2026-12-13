# Windows 11, 64-bit Windows PowerShell 5.1. Use only isolated benchmark PIDs.
# Client includes all observed descendants. Server measures the supplied PID alone.
# Short-lived children can escape polling. An observed exit truncates a child's
# counters at its last sighting. Compare processesSeen with finalProcesses.
# Summed RSS can count a shared page more than once. Private RSS avoids that.
# Simultaneous GPU engines can sum to over 100%. GPU memory is reported by PDH.
# Wait for "ready", send "start" on stdin, wait for "started", then send "stop".
# Each result is one JSON line. Repeat for another interval or close stdin to exit.
param(
    [int]$ClientPid = 0,
    [int]$ServerPid = 0,
    [ValidateRange(100,60000)][int]$IntervalMs = 1000
)

$ErrorActionPreference = 'Stop'
if (($ClientPid -eq $ServerPid) -or ($ClientPid -lt 0) -or ($ServerPid -lt 0)) {
    throw 'Supply distinct positive benchmark PIDs for -ClientPid, -ServerPid or both.'
}
if (-not [Environment]::Is64BitProcess) { throw 'Use 64-bit Windows PowerShell.' }

# Compile and warm up the sampler before reporting readiness. The measured loop
# shares one native snapshot across all targets and requires no WMI or ETW session.
Add-Type -ReferencedAssemblies System.Web.Extensions.dll, System.Core.dll, System.dll -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

public sealed class RaceMeter {
    [DllImport("ntdll.dll")]
    static extern uint NtQuerySystemInformation(int kind, [Out] byte[] data, int size, out int used);
    [DllImport("pdh.dll")]
    static extern uint PdhOpenQueryW(IntPtr source, IntPtr user, out IntPtr query);
    [DllImport("pdh.dll", CharSet=CharSet.Unicode)]
    static extern uint PdhAddEnglishCounterW(IntPtr query, string path, IntPtr user, out IntPtr counter);
    [DllImport("pdh.dll")]
    static extern uint PdhCollectQueryData(IntPtr query);
    [DllImport("pdh.dll")]
    static extern uint PdhGetRawCounterArrayW(IntPtr counter, ref int size, out int count, IntPtr buffer);
    [DllImport("pdh.dll")]
    static extern uint PdhCloseQuery(IntPtr query);

    // SYSTEM_PROCESS_INFORMATION (x64). Read only the ID and parent links
    // outside our fixture. Never inspect process names, command lines or files.
    byte[] snapshot = new byte[1024 * 1024];
    readonly Dictionary<int,int> offsets = new Dictionary<int,int>();
    readonly Dictionary<int,Target> selected = new Dictionary<int,Target>();
    readonly Process observer = Process.GetCurrentProcess();
    readonly int clientPid, serverPid;
    long clientBirth, serverBirth;

    int Snapshot() {
        const uint lengthMismatch = 0xc0000004;
        int used;
        uint status;
        while ((status = NtQuerySystemInformation(5, snapshot, snapshot.Length, out used)) == lengthMismatch)
            snapshot = new byte[checked(used + 256 * 1024)];
        if (status != 0) throw new Exception("Process counters unavailable: " + status.ToString("X"));
        offsets.Clear();
        for (int p = 0; ; ) {
            if (p > used - 256) throw new Exception("Truncated Windows process record.");
            int next = BitConverter.ToInt32(snapshot, p);
            if (next != 0 && (next < 256 || next > used - p))
                throw new Exception("Unexpected Windows process record size.");
            offsets.Add(BitConverter.ToInt32(snapshot, p+80), p);
            if (next == 0) return used;
            p += next;
        }
    }

    void Select(Target root, ref long birth, bool descendants) {
        if (root == null) return;
        int offset;
        if (!offsets.TryGetValue(root.pid, out offset)) throw new Exception("Benchmark root exited: " + root.pid);
        long created = BitConverter.ToInt64(snapshot, offset+32);
        if (birth != 0 && birth != created) throw new Exception("Benchmark PID was reused: " + root.pid);
        birth = created;
        if (selected.ContainsKey(root.pid)) throw new Exception("Client and server overlap.");
        selected.Add(root.pid, root);
        if (!descendants) return;
        int count;
        do {
            count = selected.Count;
            foreach (var pair in offsets) {
                int parent = BitConverter.ToInt32(snapshot, pair.Value+88);
                if (selected.ContainsKey(parent) && !selected.ContainsKey(pair.Key) &&
                    BitConverter.ToInt64(snapshot, pair.Value+32) >= BitConverter.ToInt64(snapshot, offsets[parent]+32))
                    selected.Add(pair.Key, root);
            }
        } while (count != selected.Count);
    }

    // One raw PDH query, localized by Windows. An absent provider is null.
    // A working provider with no instances for a particular target means zero.
    IntPtr query, gpuBuffer;
    int gpuCapacity;
    readonly IntPtr[] counters = new IntPtr[4];
    readonly string[] paths = {
        @"\GPU Engine(*)\Running Time", @"\GPU Process Memory(*)\Shared Usage",
        @"\GPU Process Memory(*)\Dedicated Usage", @"\GPU Process Memory(*)\Total Committed"
    };

    bool ReadGpu(int kind, bool baseline) {
        int size = 0, count;
        IntPtr h = counters[kind];
        const uint moreData = 0x800007d2;
        if (h == IntPtr.Zero || PdhGetRawCounterArrayW(h, ref size, out count, IntPtr.Zero) != moreData)
            return false;
        if (size > gpuCapacity) {
            gpuBuffer = gpuCapacity == 0 ? Marshal.AllocHGlobal(size) : Marshal.ReAllocHGlobal(gpuBuffer, (IntPtr)size);
            gpuCapacity = size;
        }
        if (PdhGetRawCounterArrayW(h, ref size, out count, gpuBuffer) != 0 || count == 0 || count > size/48)
            return false;
        // PDH_RAW_COUNTER_ITEM_W is 48 bytes on x64. Match pid_<digits>_
        // before reading values or materializing any per-engine instance name.
        bool hasProcessIds = false;
        for (int i = 0; i < count; i++) {
            IntPtr item = gpuBuffer + i*48, name = Marshal.ReadIntPtr(item);
            if (Marshal.ReadInt64(name) != 0x005f006400690070L) continue; // UTF-16 "pid_"
            int pid = 0, pos = 8, c;
            while ((c = Marshal.ReadInt16(name, pos)) >= '0' && c <= '9') {
                pid = pid*10 + c - '0';
                pos += 2;
            }
            if (c != '_' || pos == 8) continue;
            hasProcessIds = true;
            Target target;
            if (!selected.TryGetValue(pid, out target)) continue;
            if ((uint)Marshal.ReadInt32(item, 8) > 1) return false;
            long value = Marshal.ReadInt64(item, 24);
            if (kind == 0) target.Engine(Marshal.PtrToStringUni(name), value, baseline);
            else target.memory[kind-1].now += value;
        }
        return hasProcessIds;
    }

    // Time-weighted mean including the final partial interval, and sampled peak.
    sealed class Gauge {
        public long now, peak;
        long previous;
        double area;
        public void Sample(double seconds) {
            area += (previous + now) * 0.5 * seconds;
            peak = Math.Max(peak, now);
            previous = now;
            now = 0;
        }
        public long Average(double seconds) { return (long)Math.Round(area/seconds); }
    }

    struct Usage {
        public long birth, cpu, read, written, diskRead, diskWritten, reads, writes;
    }

    sealed class Target {
        public readonly int pid;
        public readonly Gauge[] memory = { new Gauge(), new Gauge(), new Gauge() };
        readonly Gauge rss = new Gauge(), privateRss = new Gauge(), commit = new Gauge();
        readonly Dictionary<int,Usage> previous = new Dictionary<int,Usage>();
        readonly Dictionary<string,long> gpu = new Dictionary<string,long>();
        readonly Dictionary<string,long> engines = new Dictionary<string,long>();
        Usage total;
        int processesSeen, peakProcesses, processes, finalProcesses;
        bool disk = true;

        public Target(int pid) { this.pid = pid; }

        public void Record(int id, byte[] b, int p, int used, bool baseline) {
            long birth = BitConverter.ToInt64(b, p+32);
            Usage old;
            if (!previous.TryGetValue(id, out old) || birth != old.birth) {
                old = new Usage();
                processesSeen++;
            }
            processes++;
            rss.now += BitConverter.ToInt64(b, p+144);
            privateRss.now += BitConverter.ToInt64(b, p+8);
            commit.now += BitConverter.ToInt64(b, p+200);
            var current = new Usage {
                birth = birth, cpu = BitConverter.ToInt64(b, p+40) + BitConverter.ToInt64(b, p+48),
                read = BitConverter.ToInt64(b, p+232), written = BitConverter.ToInt64(b, p+240)
            };
            // The Windows 11 x64 process extension follows the 256-byte
            // header and 80-byte thread records. PROCESS_DISK_COUNTERS records
            // filesystem-charged disk activity. General I/O also includes IPC,
            // network and cached file transfers. Neither measures device wear.
            int ext = checked(256 + 80 * BitConverter.ToInt32(b, p+4));
            int length = BitConverter.ToInt32(b, p);
            if (length == 0) length = used - p;
            disk &= length - ext >= 224;
            if (disk) {
                current.diskRead = BitConverter.ToInt64(b, p+ext);
                current.diskWritten = BitConverter.ToInt64(b, p+ext+8);
                current.reads = BitConverter.ToInt64(b, p+ext+16);
                current.writes = BitConverter.ToInt64(b, p+ext+24);
                disk = current.diskRead >= old.diskRead && current.diskWritten >= old.diskWritten
                    && current.reads >= old.reads && current.writes >= old.writes;
            }
            previous[id] = current;
            if (baseline) return;
            total.cpu += current.cpu - old.cpu;
            total.read += current.read - old.read;
            total.written += current.written - old.written;
            total.diskRead += current.diskRead - old.diskRead;
            total.diskWritten += current.diskWritten - old.diskWritten;
            total.reads += current.reads - old.reads;
            total.writes += current.writes - old.writes;
        }

        public void Engine(string instance, long ticks, bool baseline) {
            long old, sum;
            gpu.TryGetValue(instance, out old);
            gpu[instance] = ticks;
            if (baseline) return;
            const string marker = "_engtype_";
            int start = instance.IndexOf(marker, StringComparison.Ordinal);
            string type = start < 0 ? "" : instance.Substring(start+marker.Length);
            if (type.Length == 0) type = "unknown";
            engines.TryGetValue(type, out sum);
            engines[type] = sum + (ticks < old ? ticks : ticks-old);
        }

        public void Sample(double interval) {
            peakProcesses = Math.Max(peakProcesses, processes);
            finalProcesses = processes;
            processes = 0;
            rss.Sample(interval);
            privateRss.Sample(interval);
            commit.Sample(interval);
            foreach (var gauge in memory) gauge.Sample(interval);
        }

        public object Report(double seconds, bool[] valid) {
            double scale = 100 / (seconds * TimeSpan.TicksPerSecond);
            var percentages = engines.ToDictionary(pair => pair.Key, pair => pair.Value * scale);
            return new {
                pid, processesSeen, peakProcesses, finalProcesses,
                cpuMs = total.cpu / 10000.0, cpuPctOfOneCore = total.cpu * scale,
                cpuPctOfMachine = total.cpu * scale / Environment.ProcessorCount,
                avgRssBytes = rss.Average(seconds), peakRssBytes = rss.peak,
                avgPrivateRssBytes = privateRss.Average(seconds), peakPrivateRssBytes = privateRss.peak,
                avgPrivateBytes = commit.Average(seconds), peakPrivateBytes = commit.peak,
                ioReadBytes = total.read, ioWriteBytes = total.written,
                diskReadBytes = disk ? (long?)total.diskRead : null,
                diskWriteBytes = disk ? (long?)total.diskWritten : null,
                diskReadOps = disk ? (long?)total.reads : null,
                diskWriteOps = disk ? (long?)total.writes : null,
                gpuPctByEngine = valid[0] ? percentages : null,
                gpuPctSum = valid[0] ? (double?)percentages.Values.Sum() : null,
                avgGpuSharedBytes = valid[1] ? (long?)memory[0].Average(seconds) : null,
                peakGpuSharedBytes = valid[1] ? (long?)memory[0].peak : null,
                avgGpuDedicatedBytes = valid[2] ? (long?)memory[1].Average(seconds) : null,
                peakGpuDedicatedBytes = valid[2] ? (long?)memory[1].peak : null,
                avgGpuCommittedBytes = valid[3] ? (long?)memory[2].Average(seconds) : null,
                peakGpuCommittedBytes = valid[3] ? (long?)memory[2].peak : null
            };
        }
    }

    RaceMeter(int client, int server) { clientPid = client; serverPid = server; }

    object Measure(int intervalMs, bool warmup) {
        var client = clientPid == 0 ? null : new Target(clientPid);
        var server = serverPid == 0 ? null : new Target(serverPid);
        var valid = new bool[] { true, true, true, true };
        var cpu = observer.TotalProcessorTime;
        var active = new Stopwatch();
        var clock = new Stopwatch();
        double last = 0;
        int samples = 0;
        Task<string> command = null;
        bool stop = false;
        do {
            active.Start();
            int used = Snapshot();
            if (samples == 0) clock.Start();
            double now = samples == 0 ? 0 : clock.Elapsed.TotalSeconds;
            selected.Clear();
            Select(client, ref clientBirth, true);
            Select(server, ref serverBirth, false);
            if (selected.ContainsKey(observer.Id)) throw new Exception("Sampler inside measured tree.");
            foreach (var pair in selected)
                pair.Value.Record(pair.Key, snapshot, offsets[pair.Key], used, samples == 0);
            bool collected = query != IntPtr.Zero && PdhCollectQueryData(query) == 0;
            for (int i = 0; i < counters.Length; i++)
                valid[i] &= collected && ReadGpu(i, samples == 0);
            if (client != null) client.Sample(now-last);
            if (server != null) server.Sample(now-last);
            last = now;
            samples++;
            active.Stop();
            if (stop || warmup) break;
            if (command == null) {
                command = Task.Run(() => Console.ReadLine());
                Console.WriteLine("{\"event\":\"started\"}");
            }
            stop = command.Wait(intervalMs - (int)(clock.ElapsedMilliseconds % intervalMs));
            if (stop && command.Result != null && command.Result != "stop") throw new Exception("Expected stop.");
        } while (true);
        if (warmup) return null;
        return new {
            @event = "result", seconds = last, samples, intervalMs, logicalCpus = Environment.ProcessorCount,
            observerCpuMs = (observer.TotalProcessorTime - cpu).TotalMilliseconds,
            observerElapsedMs = active.Elapsed.TotalMilliseconds,
            client = client == null ? null : client.Report(last, valid),
            server = server == null ? null : server.Report(last, valid)
        };
    }

    public static void Run(int client, int server, int intervalMs) {
        var m = new RaceMeter(client, server);
        try {
            if (PdhOpenQueryW(IntPtr.Zero, IntPtr.Zero, out m.query) == 0) {
                for (int i = 0; i < m.paths.Length; i++)
                    if (PdhAddEnglishCounterW(m.query, m.paths[i], IntPtr.Zero, out m.counters[i]) != 0)
                        m.counters[i] = IntPtr.Zero;
            }
            var json = new JavaScriptSerializer();
            m.Measure(intervalMs, true);
            Console.WriteLine(json.Serialize(new { @event = "ready" }));
            string command;
            while ((command = Console.ReadLine()) != null) {
                if (command != "start") throw new Exception("Expected start.");
                Console.WriteLine(json.Serialize(m.Measure(intervalMs, false)));
            }
        } finally {
            if (m.query != IntPtr.Zero) PdhCloseQuery(m.query);
            Marshal.FreeHGlobal(m.gpuBuffer);
            m.observer.Dispose();
        }
    }
}
'@
[RaceMeter]::Run($ClientPid, $ServerPid, $IntervalMs)

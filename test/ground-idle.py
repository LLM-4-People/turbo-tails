"""Exercise the actual admission checks with a virtual clock and no GPU."""
import ast
from pathlib import Path
from types import SimpleNamespace

source = Path(__file__).parent.parent / 'scripts' / 'ground-egl.py'
tree = ast.parse(source.read_text())
functions = [node for node in tree.body
             if isinstance(node, ast.FunctionDef) and node.name in ('require', 'idle', 'utilization')]
assert len(functions) == 3
checks = compile(ast.Module(body=functions, type_ignores=[]), str(source), 'exec')


def exercise(rows, baseline, calls, accepted, paced=True):
    clock = SimpleNamespace(value=0, samples=0)

    def sample(command, **options):
        assert command[0] == '/usr/bin/nvidia-smi'
        assert options['capture_output'] and options['check']
        assert 0 < options['timeout'] <= min(1.8, 3 - clock.value)
        clock.value += .035
        clock.samples += 1
        return SimpleNamespace(stdout=rows[clock.samples-1])

    def sleep(seconds):
        assert seconds == .5
        clock.value += seconds

    env = dict(time=SimpleNamespace(monotonic=lambda: clock.value, sleep=sleep),
               subprocess=SimpleNamespace(run=sample, DEVNULL=-3),
               sys=SimpleNamespace(argv=['proof.py', '--paced'] if paced else ['proof.py']))
    exec(checks, env)
    try:
        result = env['idle'](baseline)
    except (RuntimeError, ValueError):
        assert not accepted, rows
    else:
        assert accepted, rows
        if paced:
            assert result == (baseline or (2, 1000))
    assert clock.samples == calls and clock.value < 3, rows


# GPU, encoder, decoder, session count, used MiB, free MiB
ready = b'3,0,3,2,1000,19110'
busy = b'60,0,1,2,1000,19110'
video = b'0,1,0,2,1000,19110'
decode = b'0,0,4,2,1000,19110'
previous = (2, 991)
for baseline in (None, previous):
    for wait in range(6):
        exercise([busy]*wait + [ready], baseline, wait+1, True)
    for row in (busy, video, decode):
        exercise([row]*7, baseline, 6, False)
        exercise([busy, row, ready], baseline, 3, True)
    for unsafe in (b'0,0,0,1,1000,19110', b'0,0,0,2,1513,19110', b'0,0,0,2,1000,16383',
                   b'0,0,N/A,2,1000,19110', b'-1,0,0,2,1000,19110', b'', ready + b'\n' + ready):
        exercise([busy, unsafe, ready], baseline, 2, False)

exercise([b'3,0,3,2,1503,16384'], previous, 1, True)
exercise([b'0,0,0,2,1504,16384'], previous, 1, False)
exercise([b'0,0,0,3,1000,19110'], None, 1, False)
exercise([b'0,0,0,0,64,19110'], None, 1, True, paced=False)
exercise([b'0,0,0,0,65,19110'], None, 1, False, paced=False)
exercise([b'0,0,0,1,64,19110'], None, 1, False, paced=False)

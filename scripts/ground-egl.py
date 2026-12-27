"""Bounded release proof emitted by ground-proof.js. Run with python3 -I -B -."""
import base64
import ctypes as C
import hashlib
import json
import subprocess
import sys
import time
import zlib

payload = zlib.decompress(base64.b64decode('INPUT_PAYLOAD', validate=True))
job = json.loads(payload)
sizes = [(224, 128), (224, 128), (997, 559)]
P, I, U, S, B = C.c_void_p, C.c_int, C.c_uint, C.c_char_p, C.c_ubyte
ip, up = C.POINTER(I), C.POINTER(U)
stage = 'initial'


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def utilization(timeout):
    fields = 'utilization.gpu,utilization.encoder,utilization.decoder,encoder.stats.sessionCount,memory.used,memory.free'
    result = subprocess.run(['/usr/bin/nvidia-smi', '--query-gpu=' + fields, '--format=csv,noheader,nounits'],
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout, check=True)
    values = [int(n) for n in result.stdout.split(b',')]
    require(len(values) == 6 and min(values) >= 0, 'invalid GPU sample')
    return values


def idle(initial=None):
    # Pause all rendering during brief utilization bursts. The memory and
    # session baseline stays fixed from the very first observation.
    deadline = time.monotonic() + 3
    while True:
        remaining = deadline - time.monotonic()
        require(remaining > 0, 'GPU sample timeout')
        gpu, encoder, decoder, sessions, used, free = utilization(min(remaining, 1.8))
        if not sys.argv[1:]:
            require(gpu == encoder == decoder == sessions == 0 and used <= (512 if initial else 64),
                    'GPU not idle')
            return sessions, used
        if initial is None:
            initial = sessions, used
        require(sessions <= 2 and sessions == initial[0], 'encoder sessions changed')
        require(free >= 16384, 'free memory low')
        require(used <= initial[1] + 512, 'GPU memory increased')
        if gpu <= 3 and encoder == 0 and decoder <= 3:
            return initial
        require(time.monotonic() + .5 < deadline, 'busy GPU %d encoder %d decoder %d' % (gpu, encoder, decoder))
        time.sleep(.5)


def link(lib, name, result, *args):
    f = getattr(lib, name)
    f.argtypes, f.restype = args, result
    return f


def render(initial):
    global stage
    g = C.CDLL('libGLESv2.so.2')

    def gl(name, result, *args):
        return link(g, 'gl' + name, result, *args)

    def check():
        require(gl('GetError', U)() == 0, 'GLES error')

    stage = 'hardware verification'
    string = gl('GetString', S, U)
    require(b'NVIDIA' in string(0x1F00) and b'RTX ' in string(0x1F01),
            'unexpected renderer')
    require(b'OpenGL ES 3.' in string(0x1F02), 'ES 3 unavailable')
    stage = 'pre-draw idle gate'
    idle(initial)

    def make(name):
        item = U()
        gl('Gen' + name, None, I, up)(1, C.byref(item))
        require(item.value, 'allocation failed')
        return item.value

    def texture(unit, width, height, pixels, mips=False, clamp=False):
        gl('ActiveTexture', None, U)(0x84C0 + unit)
        handle = make('Textures')
        gl('BindTexture', None, U, U)(0x0DE1, handle)
        gl('TexImage2D', None, U, I, I, I, I, I, U, U, S)(
            0x0DE1, 0, 0x8058, width, height, 0, 0x1908, 0x1401, pixels)
        param = gl('TexParameteri', None, U, U, I)
        param(0x0DE1, 0x2801, 0x2703 if mips else 0x2601)
        if clamp:
            param(0x0DE1, 0x2802, 0x812F)
            param(0x0DE1, 0x2803, 0x812F)
        if mips:
            gl('GenerateMipmap', None, U)(0x0DE1)
        return handle

    stage = 'RGBA8 target'
    color = texture(2, *sizes[-1], None)
    gl('BindFramebuffer', None, U, U)(0x8D40, make('Framebuffers'))
    gl('FramebufferTexture2D', None, U, U, U, U, I)(0x8D40, 0x8CE0, 0x0DE1, color, 0)
    require(gl('CheckFramebufferStatus', U, U)(0x8D40) == 0x8CD5, 'incomplete framebuffer')
    # Synthetic aggregate, weather and mirror use the same deterministic
    # texels but retain their individual wrap and filtering modes.
    weather = base64.b64decode(job['weather'], validate=True)
    require(len(weather) == 256 * 256 * 4, 'invalid weather data')
    texture(0, 256, 256, weather, mips=True)
    texture(3, 256, 256, weather, clamp=True)
    texture(4, 256, 256, weather, mips=True, clamp=True)
    gl('ActiveTexture', None, U)(0x84C1)
    gl('BindTexture', None, U, U)(0x0DE1, make('Textures'))
    depth = bytes((U * 256)(*((i % 17) * 0x0fffffff for i in range(256))))
    gl('TexImage2D', None, U, I, I, I, I, I, U, U, S)(
        0x0DE1, 0, 0x81A6, 16, 16, 0, 0x1902, 0x1405, depth)
    param = gl('TexParameteri', None, U, U, I)
    param(0x0DE1, 0x2801, 0x2601)
    param(0x0DE1, 0x2802, 0x812F)
    param(0x0DE1, 0x2803, 0x812F)
    param(0x0DE1, 0x884C, 0x884E)
    check()

    stage = 'ground geometry'
    gl('BindVertexArray', None, U)(make('VertexArrays'))
    vertices = base64.b64decode(job['vertices'], validate=True)
    require(len(vertices) == 64 * 40, 'unexpected packed geometry')
    indices = [4*i+j for i in range(16) for j in (0, 1, 2, 0, 2, 3)]
    for target, data in [(0x8892, vertices), (0x8893, bytes((C.c_ushort * 96)(*indices)))]:
        gl('BindBuffer', None, U, U)(target, make('Buffers'))
        gl('BufferData', None, U, C.c_ssize_t, S, U)(target, len(data), data, 0x88E4)
    for i, offset in enumerate((0, 12, 16, 28)):
        gl('EnableVertexAttribArray', None, U)(i)
        if i == 1:
            gl('VertexAttribIPointer', None, U, I, U, I, P)(i, 1, 0x1404, 40, offset)
        else:
            gl('VertexAttribPointer', None, U, I, U, B, I, P)(i, 3, 0x1406, 0, 40, offset)
    check()

    def shader(kind, text):
        source = text.encode()
        require(source.startswith(b'#version 300 es') and len(source) < 100000, 'invalid shader')
        handle = gl('CreateShader', U, U)(kind)
        gl('ShaderSource', None, U, I, C.POINTER(S), ip)(handle, 1, C.byref(S(source)), None)
        gl('CompileShader', None, U)(handle)
        ok = I()
        gl('GetShaderiv', None, U, U, ip)(handle, 0x8B81, C.byref(ok))
        require(ok.value, 'shader compile failed')
        return handle

    def program(vertex, source):
        frag = shader(0x8B30, source)
        handle = gl('CreateProgram', U)()
        for part in (vertex, frag):
            gl('AttachShader', None, U, U)(handle, part)
        gl('LinkProgram', None, U)(handle)
        gl('DeleteShader', None, U)(frag)
        ok = I()
        gl('GetProgramiv', None, U, U, ip)(handle, 0x8B82, C.byref(ok))
        require(ok.value, 'link failed')
        return handle

    use = gl('UseProgram', None, U)
    discard = gl('DeleteProgram', None, U)
    locate = gl('GetUniformLocation', I, U, S)

    def sample(handle, index, route, pose):
        use(handle)
        width, height = pose['width'], pose['height']
        gl('Viewport', None, I, I, I, I)(0, 0, width, height)
        ints = dict(course=index, circuit=route['circuit'], themed=int(bool(route.get('world'))),
                    shade=1, bounce=3, skies=4, vistas=4, surfaces=4, tempest=4,
                    reflection=int(pose['front'][0] != 0))
        for key, value in ints.items():
            gl('Uniform1i', None, I, I)(locate(handle, key.encode()), value)
        for group in (route['vectors'], pose):
            for key, value in group.items():
                if key not in ('width', 'height'):
                    n = len(value)
                    require(n in (1, 3, 4), 'invalid uniform')
                    gl('Uniform' + str(n) + 'f', None, I, *([C.c_float] * n))(locate(handle, key.encode()), *value)
        check()
        gl('Clear', None, U)(0x4000)
        gl('DrawElements', None, U, I, U, P)(4, 96, 0x1403, None)
        image = (B * (4 * width * height))()
        gl('ReadPixels', None, I, I, I, I, U, U, P)(0, 0, width, height, 0x1908, 0x1401, image)
        check()
        return bytes(image)

    stage = 'release comparisons'
    rows = [[] for _ in job['courses']]
    for form, (vertex_source, fragment) in enumerate(job['forms']):
        vertex = shader(0x8B31, vertex_source)
        reference = program(vertex, fragment)
        for index, route in enumerate(job['courses']):
            stage = 'ground course %d form %d' % (index, form)
            if sys.argv[1:]:
                idle(initial)
            trial = program(vertex, route['sources'][form])
            hashes = [hashlib.sha256() for _ in range(3)]
            pixels = changed = 0
            for pose in job['poses']:
                a, b, c = [sample(handle, index, route, pose) for handle in (reference, reference, trial)]
                red = a[::4]
                require(max(red) - min(red) > 20 and min(a[3::4]) > 0, 'blank or incomplete control')
                pixels += len(red)
                if a != c:
                    changed += sum(x != y for x, y in zip(memoryview(a).cast('I'), memoryview(c).cast('I')))
                for fingerprint, frame in zip(hashes, (a, b, c)):
                    fingerprint.update(frame)
            use(0)
            discard(trial)
            if sys.argv[1:]:
                # ReadPixels has completed all nine draws for this form.
                time.sleep(.2)
            rows[index].append(dict(course=index, form=form, draws=3*len(sizes), pixels=pixels, changed=changed,
                                    reference=hashes[0].hexdigest(), control=hashes[1].hexdigest(),
                                    trial=hashes[2].hexdigest()))
        discard(reference)
        gl('DeleteShader', None, U)(vertex)
        check()
    print(json.dumps(dict(id=hashlib.sha256(payload).hexdigest(), renderer='NVIDIA RTX GLES3', rows=rows)))


def main():
    global stage
    require(len(job['forms']) == 2 and 0 < len(job['courses']) <= 23, 'invalid job size')
    require([(p['width'], p['height']) for p in job['poses']] == sizes, 'unexpected workload')
    stage = 'initial idle gate'
    require(sys.argv[1:] in ([], ['--paced']), 'unexpected arguments')
    initial = idle()
    stage = 'EGL device'
    lib = C.CDLL('libEGL.so.1')
    proc = link(lib, 'eglGetProcAddress', P, S)
    query = proc(b'eglQueryDevicesEXT')
    platform = proc(b'eglGetPlatformDisplayEXT')
    require(query and platform, 'EGL device platform unavailable')
    dev, count = (P * 4)(), I()
    require(C.CFUNCTYPE(U, I, C.POINTER(P), ip)(query)(4, dev, C.byref(count)) and count.value == 1,
            'expected one NVIDIA EGL device')
    d = C.CFUNCTYPE(P, U, P, ip)(platform)(0x313F, dev[0], None)
    require(d and link(lib, 'eglInitialize', U, P, ip, ip)(d, None, None), 'headless EGL unavailable')
    surface = ctx = None
    current = link(lib, 'eglMakeCurrent', U, P, P, P, P)
    try:
        stage = 'ES3 configuration'
        require(link(lib, 'eglBindAPI', U, U)(0x30A0), 'ES API unavailable')
        config = P()
        attrs = (I * 5)(0x3033, 1, 0x3040, 0x40, 0x3038)
        require(link(lib, 'eglChooseConfig', U, P, ip, C.POINTER(P), I, ip)(
            d, attrs, C.byref(config), 1, C.byref(count)) and count.value == 1, 'pbuffer unavailable')
        surface = link(lib, 'eglCreatePbufferSurface', P, P, P, ip)(
            d, config, (I * 5)(0x3057, 1, 0x3056, 1, 0x3038))
        attrs = [0x3098, 3]
        if sys.argv[1:]:
            extensions = link(lib, 'eglQueryString', S, P, I)(d, 0x3055)
            if extensions and b'EGL_IMG_context_priority' in extensions.split():
                attrs.extend([0x3100, 0x3103])  # EGL_CONTEXT_PRIORITY_LOW_IMG
        attrs.append(0x3038)
        ctx = link(lib, 'eglCreateContext', P, P, P, P, ip)(d, config, None, (I * len(attrs))(*attrs))
        require(surface and ctx and current(d, surface, surface, ctx), 'ES3 context unavailable')
        render(initial)
    finally:
        current(d, None, None, None)
        if ctx:
            link(lib, 'eglDestroyContext', U, P, P)(d, ctx)
        if surface:
            link(lib, 'eglDestroySurface', U, P, P)(d, surface)
        link(lib, 'eglTerminate', U, P)(d)
        link(lib, 'eglReleaseThread', U)()


try:
    main()
except Exception as exc:
    print(stage, str(exc) if type(exc) is RuntimeError else type(exc).__name__, file=sys.stderr, flush=True)
    sys.exit(1)

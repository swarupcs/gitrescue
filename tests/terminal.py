import os, pty, sys, select
pid, fd = pty.fork()
if not pid:
    import termios, fcntl, struct
    fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH",40,120,0,0))
    os.execv(sys.argv[1], sys.argv[1:] + ['recover', '--no-color'])
output = b''
while b'without switching' not in output:
    assert select.select([fd], [], [], 5)[0], output
    output += os.read(fd, 4096)
import time
time.sleep(0.2)
os.write(fd, b'\x03')
assert os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) == 130

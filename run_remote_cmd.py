import os
import shutil
import subprocess
import sys

host = "196.189.94.149"
user = "bmh"
pw = "   "

def find_tool(names):
    for n in names:
        p = shutil.which(n)
        if p: return p
    for d in [r"C:\Program Files\PuTTY", r"C:\Program Files (x86)\PuTTY", os.path.expandvars(r"%LOCALAPPDATA%\Programs\PuTTY")]:
        for n in names:
            p = os.path.join(d, n)
            if os.path.isfile(p): return p
    return None

PLINK = find_tool(["plink", "plink.exe"])
PSCP = find_tool(["pscp", "pscp.exe"])

def run_remote(cmd):
    res = subprocess.run(
        [PLINK, "-batch", "-ssh", "-pw", pw, f"{user}@{host}", cmd],
        capture_output=True, text=True, encoding='utf-8', errors='replace'
    )
    return res.returncode, res.stdout, res.stderr

def run_sudo(cmd):
    wrapped = f"echo '{pw}' | sudo -S bash -c {subprocess.list2cmdline([cmd])}"
    return run_remote(wrapped)

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "docker ps"
    rc, out, err = run_remote(cmd)
    print("RC:", rc)
    print("OUT:\n", out)
    if err:
        print("ERR:\n", err)

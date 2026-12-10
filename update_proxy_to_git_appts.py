from run_remote_cmd import run_remote

script = '''python3 -c '
import subprocess, re
out = subprocess.check_output(["docker", "exec", "bahmni-standard-proxy-1", "cat", "/usr/local/apache2/conf/bahmni-proxy.conf"]).decode("utf-8")

pattern = r"# Appointments\\s+ProxyPass /appointments [^\\n]+\\s+ProxyPassReverse /appointments [^\\n]+"

new_block = """# Appointments (using git appointments app with Ethiopian calendar)
ProxyPass /appointments http://bahmni-web:8091/bahmni/appointments
ProxyPassReverse /appointments http://bahmni-web:8091/bahmni/appointments

ProxyPass /components http://bahmni-web:8091/bahmni/components
ProxyPassReverse /components http://bahmni-web:8091/bahmni/components

ProxyPass /common http://bahmni-web:8091/bahmni/common
ProxyPassReverse /common http://bahmni-web:8091/bahmni/common

ProxyPass /lib http://bahmni-web:8091/bahmni/lib
ProxyPassReverse /lib http://bahmni-web:8091/bahmni/lib

ProxyPass /styles http://bahmni-web:8091/bahmni/styles
ProxyPassReverse /styles http://bahmni-web:8091/bahmni/styles

ProxyPass /images http://bahmni-web:8091/bahmni/images
ProxyPassReverse /images http://bahmni-web:8091/bahmni/images"""

if re.search(pattern, out):
    out = re.sub(pattern, new_block, out)
    p = subprocess.Popen(["docker", "exec", "-i", "bahmni-standard-proxy-1", "sh", "-c", "cat > /usr/local/apache2/conf/bahmni-proxy.conf"], stdin=subprocess.PIPE)
    p.communicate(input=out.encode("utf-8"))
    if p.returncode == 0:
        print("Updated bahmni-proxy.conf successfully")
        subprocess.run(["docker", "exec", "bahmni-standard-proxy-1", "httpd", "-k", "graceful"])
        print("Reloaded apache proxy")
    else:
        print("Error writing bahmni-proxy.conf")
else:
    print("pattern not found in bahmni-proxy.conf")
' '''

rc, out, err = run_remote(script)
print("RC:", rc)
print("OUT:\n", out)
if err:
    print("ERR:\n", err)

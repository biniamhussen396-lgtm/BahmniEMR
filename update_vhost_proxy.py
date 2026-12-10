from run_remote_cmd import run_remote

script = '''python3 -c '
import subprocess
out = subprocess.check_output(["docker", "exec", "bahmni-standard-proxy-1", "cat", "/usr/local/apache2/conf/bahmni-proxy.conf"]).decode("utf-8")

# Remove from outside VirtualHost if there
out = out.replace("""# Rewrite appointmentsApi/speciality to rest/v1/speciality
RewriteRule ^/openmrs/ws/appointmentsApi/speciality/(.*)$ http://openmrs:8080/openmrs/ws/rest/v1/speciality/$1 [P,L]
RewriteRule ^/openmrs/ws/appointmentsApi/speciality$ http://openmrs:8080/openmrs/ws/rest/v1/speciality/all [P,L]
""", "")

rewrite_rule = """
    # AppointmentsApi to rest/v1 fallback
    RewriteRule ^/openmrs/ws/appointmentsApi/speciality/(.*)$ http://openmrs:8080/openmrs/ws/rest/v1/speciality/$1 [P,L]
    RewriteRule ^/openmrs/ws/appointmentsApi/speciality$ http://openmrs:8080/openmrs/ws/rest/v1/speciality/all [P,L]
"""

pos = out.find("<VirtualHost *:443>")
if pos != -1:
    vhost_end = out.find("RewriteEngine on", pos)
    if vhost_end != -1:
        insert_pos = out.find("\\n", vhost_end) + 1
        out = out[:insert_pos] + rewrite_rule + out[insert_pos:]
        p = subprocess.Popen(["docker", "exec", "-i", "bahmni-standard-proxy-1", "sh", "-c", "cat > /usr/local/apache2/conf/bahmni-proxy.conf"], stdin=subprocess.PIPE)
        p.communicate(input=out.encode("utf-8"))
        if p.returncode == 0:
            print("Successfully updated bahmni-proxy.conf inside <VirtualHost *:443>")
            subprocess.run(["docker", "exec", "bahmni-standard-proxy-1", "httpd", "-k", "graceful"])
            print("Reloaded apache")
' '''

rc, out, err = run_remote(script)
print("RC:", rc)
print("OUT:", out)
if err:
    print("ERR:", err)

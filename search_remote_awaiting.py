from run_remote_sudo import run_sudo_cmd

out, err = run_sudo_cmd("docker exec bahmni-standard-bahmni-web-1 grep -rn 'Awaiting' /usr/local/apache2/htdocs/ 2>/dev/null")
print("BAHMNI-WEB:\n", out[:500])

out2, err2 = run_sudo_cmd("docker exec bahmni-standard-appointments-1 grep -rn 'Awaiting' /usr/local/apache2/htdocs/ 2>/dev/null")
print("APPOINTMENTS CONTAINER:\n", out2[:500])

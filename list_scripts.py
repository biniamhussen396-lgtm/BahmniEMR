import re
with open('server_samples_to_collect.html', 'r', encoding='utf-8') as f:
    html = f.read()
scripts = re.findall(r'<script[^>]*src=[\'"]([^\'"]+)[\'"]', html)
for s in scripts:
    print(s)

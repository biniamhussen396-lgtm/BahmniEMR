import re

def find_ajax_calls(file_path):
    with open(file_path, 'r', encoding='utf-8') as f:
        content = f.read()
    calls = re.findall(r'new\s+Ajax\.Request\s*\(\s*([^,]+),\s*\{([^}]+)\}', content)
    print(f"File {file_path}: found {len(calls)} Ajax.Request calls")
    for url, opts in calls[:8]:
        print("  URL:", url.strip()[:60])
        print("  Opts:", opts.replace('\n', ' ')[:100])

find_ajax_calls('openelis-jsp/dashboard/samplesToCollect.jsp')
find_ajax_calls('openelis-jsp/dashboard/samplesCollected.jsp')

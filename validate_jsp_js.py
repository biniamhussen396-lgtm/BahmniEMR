import re, subprocess, os, tempfile

def test_jsp_js(filepath):
    print(f"=== Testing JS in {filepath} ===")
    with open(filepath, 'r', encoding='utf-8') as f:
        content = f.read()

    # Replace JSP expressions like <%= ... %> with dummy values
    cleaned = re.sub(r'<%=.*?%>', '"DUMMY"', content)
    # Replace JSP tags <% ... %> with comments
    cleaned = re.sub(r'<%.*?%>', '/* JSP */', cleaned, flags=re.DOTALL)

    scripts = re.findall(r'<script[^>]*>(.*?)</script>', cleaned, flags=re.DOTALL)
    print(f"Found {len(scripts)} script blocks")
    for i, s in enumerate(scripts):
        if not s.strip():
            continue
        mocked = "var window = global; var document = { getElementById: function(){ return {}; }, querySelectorAll: function(){ return []; } }; var jQuery = function(){ return { length: 0, click: function(){}, text: function(){}, html: function(){}, on: function(){} }; }; jQuery.ajax = function(){}; var j = jQuery; var $ = jQuery;\n" + s
        with tempfile.NamedTemporaryFile(mode='w', suffix='.js', delete=False, encoding='utf-8') as tf:
            tf.write(mocked)
            temp_name = tf.name

        try:
            res = subprocess.run(['node', '--check', temp_name], capture_output=True, text=True)
            if res.returncode != 0:
                print(f"ERROR in script block {i}:")
                for errline in res.stderr.splitlines()[:10]:
                    print("  ", errline)
            else:
                print(f"Script block {i}: SYNTAX OK")
        finally:
            if os.path.exists(temp_name):
                os.remove(temp_name)

if __name__ == '__main__':
    test_jsp_js('openelis-jsp/dashboard/samplesToCollect.jsp')
    test_jsp_js('openelis-jsp/dashboard/samplesCollected.jsp')

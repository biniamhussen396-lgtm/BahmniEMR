import re, io

# 1) find unbalanced double-quote lines inside scriptlets of sendToBilling.jsp (local)
path = r'C:\Users\COMPUTER\Documents\emr\openelis-jsp\dashboard\sendToBilling.jsp'
src = open(path, 'rb').read().decode('utf-8', 'replace')
lines = src.split('\n')

in_script = False
in_str = False
esc = False
in_line_comment = False
in_block_comment = False
broken = []
for idx, line in enumerate(lines, 1):
    if not in_script:
        # find scriptlet starts
        pos = 0
        opens = [m.start() for m in re.finditer(r'<%(?![%=])', line)]
        # simple: if line contains <% (not directive/expr) and no %>, enter
        for m in re.finditer(r'<%(?![=%])', line):
            in_script = True
            rest = line[m.end():]
            end = rest.find('%>')
            if end >= 0:
                in_script = False
            else:
                break
        continue
    # inside scriptlet
    i = 0
    n = len(line)
    closed_here = False
    while i < n:
        ch = line[i]
        if in_line_comment:
            break
        if in_block_comment:
            if ch == '*' and i+1 < n and line[i+1] == '/':
                in_block_comment = False; i += 2; continue
            i += 1; continue
        if in_str:
            if esc:
                esc = False
            elif ch == '\\':
                esc = True
            elif ch == '"':
                in_str = False
            i += 1; continue
        # not in string
        if ch == '/' and i+1 < n and line[i+1] == '/':
            in_line_comment = True; break
        if ch == '/' and i+1 < n and line[i+1] == '*':
            in_block_comment = True; i += 2; continue
        if ch == '"':
            in_str = True; esc = False
        if ch == '%' and i+1 < n and line[i+1] == '>':
            closed_here = True
            in_script = False
            break
        i += 1
    if in_str and not closed_here:
        broken.append((idx, line.strip()[:110]))
    in_line_comment = False  # comments don't continue (except block)

print("BROKEN STRING LINES (scriptlet, string open at EOL):")
for idx, txt in broken:
    print(f"  L{idx}: {txt}")
print("total:", len(broken))

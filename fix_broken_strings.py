import re

path = r'C:\Users\COMPUTER\Documents\emr\openelis-jsp\dashboard\sendToBilling.jsp'
src = open(path, 'rb').read().decode('utf-8', 'replace')

# split on \n (keeps \r at end of CRLF lines), same as list_broken_strings.py
lines = src.split('\n')

def detect(lines):
    """Same state machine as list_broken_strings.py -> 1-based indices of lines
    where a scriptlet string literal is still open at end-of-line."""
    in_script = False
    in_str = False
    esc = False
    in_line_comment = False
    in_block_comment = False
    broken = []
    for idx, line in enumerate(lines, 1):
        if not in_script:
            for m in re.finditer(r'<%(?![=%])', line):
                in_script = True
                rest = line[m.end():]
                end = rest.find('%>')
                if end >= 0:
                    in_script = False
                else:
                    break
            continue
        i = 0
        n = len(line)
        closed_here = False
        while i < n:
            ch = line[i]
            if in_line_comment:
                break
            if in_block_comment:
                if ch == '*' and i + 1 < n and line[i + 1] == '/':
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
            if ch == '/' and i + 1 < n and line[i + 1] == '/':
                in_line_comment = True; break
            if ch == '/' and i + 1 < n and line[i + 1] == '*':
                in_block_comment = True; i += 2; continue
            if ch == '"':
                in_str = True; esc = False
            if ch == '%' and i + 1 < n and line[i + 1] == '>':
                closed_here = True
                in_script = False
                break
            i += 1
        if in_str and not closed_here:
            broken.append(idx)
        in_line_comment = False
    return broken

broken = detect(lines)
print("broken before:", broken)

# join bottom-up so earlier indices stay valid
for idx in reversed(broken):
    a = lines[idx - 1]
    b = lines[idx]
    a_cr = a.endswith('\r')
    a_core = a[:-1] if a_cr else a
    b_core = b[:-1] if b.endswith('\r') else b
    joined = a_core.rstrip() + ' ' + b_core.lstrip()
    if a_cr:
        joined += '\r'
    lines[idx - 1] = joined
    del lines[idx]

out = '\n'.join(lines)
open(path, 'wb').write(out.encode('utf-8'))

# re-detect on the written file
src2 = open(path, 'rb').read().decode('utf-8', 'replace')
broken2 = detect(src2.split('\n'))
print("broken after:", broken2)
print("RESULT:", "OK - 0 broken" if not broken2 else "STILL BROKEN")

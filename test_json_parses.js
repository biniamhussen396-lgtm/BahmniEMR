var fs = require('fs');
var code = fs.readFileSync('ready_script.js', 'utf8');

// Find all JSON.parse calls in ready_script.js
var re = /JSON\.parse\('(.*?)'\)/g;
var match;
var count = 0;
while ((match = re.exec(code)) !== null) {
    count++;
    try {
        var str = match[1];
        // unescape js string
        var parsed = JSON.parse(str.replace(/\\'/g, "'").replace(/\\"/g, '"'));
        console.log("Match " + count + " parsed successfully, items: " + parsed.length);
    } catch(e) {
        console.error("Match " + count + " FAILED to parse:", e.message);
        console.log("Snippet:", match[1].substring(0, 200));
    }
}

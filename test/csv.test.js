// Export CSV test — real buildCsv/csvField/exportFilename from popup.js.
const { buildCsv, csvField, exportFilename, CSV_HEADER } = require("../popup.js");

let ok = true;
const check = (label, got, want) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  if (!pass) ok = false;
  console.log((pass ? "PASS " : "FAIL ") + label + (pass ? "" : `\n   got=${JSON.stringify(got)}\n  want=${JSON.stringify(want)}`));
};

check("plain field", csvField("hello"), "hello");
check("comma quoted", csvField("Nocturne, live"), '"Nocturne, live"');
check("quote doubled", csvField('say "hi"'), '"say ""hi"""');
check("newline quoted", csvField("line1\nline2"), '"line1\nline2"');
check("number passthrough", csvField(93), "93");
check("null -> empty", csvField(null), "");

const videos = [
  { videoId: "dQw4w9WgXcQ", title: "Never Gonna Give You Up", percentWatched: 0 },
  { videoId: "_OBlgSz8sSM", title: "Chopin: Nocturne op.9 No.2, live", percentWatched: 93 },
  { videoId: "abcdefghijk", title: 'He said "watch this"', percentWatched: 100 },
];
const lines = buildCsv(videos).split("\r\n");
check("header row", lines[0], "videoId,url,title,percentWatched");
check("row 1", lines[1], "dQw4w9WgXcQ,https://www.youtube.com/watch?v=dQw4w9WgXcQ,Never Gonna Give You Up,0");
check("row 2 (comma quoted)", lines[2], '_OBlgSz8sSM,https://www.youtube.com/watch?v=_OBlgSz8sSM,"Chopin: Nocturne op.9 No.2, live",93');
check("row 3 (quotes doubled)", lines[3], 'abcdefghijk,https://www.youtube.com/watch?v=abcdefghijk,"He said ""watch this""",100');
check("trailing CRLF", lines[lines.length - 1], "");
check("header constant", CSV_HEADER, ["videoId", "url", "title", "percentWatched"]);
check("filename format", exportFilename(new Date("2026-07-23T12:00:00Z")), "watch-later-2026-07-23.csv");

console.log(ok ? "\nALL PASS" : "\nFAILURES");
process.exit(ok ? 0 : 1);

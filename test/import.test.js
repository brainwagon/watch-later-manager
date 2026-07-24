// Import CSV test — real parseCsv/planImport/parseVideoId from popup.js, incl. a
// full export -> parse -> plan round-trip.
const { buildCsv, parseCsv, planImport, parseVideoId } = require("../popup.js");

let ok = true;
const check = (label, got, want) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  if (!pass) ok = false;
  console.log((pass ? "PASS " : "FAIL ") + label + (pass ? "" : `\n   got=${JSON.stringify(got)}\n  want=${JSON.stringify(want)}`));
};

check("v= param", parseVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
check("v= with extra params", parseVideoId("https://youtube.com/watch?v=_OBlgSz8sSM&t=42s"), "_OBlgSz8sSM");
check("youtu.be", parseVideoId("https://youtu.be/abcdefghijk"), "abcdefghijk");
check("garbage -> empty", parseVideoId("not a url"), "");

const videos = [
  { videoId: "dQw4w9WgXcQ", title: "Never Gonna Give You Up", percentWatched: 0 },
  { videoId: "_OBlgSz8sSM", title: "Chopin: Nocturne op.9 No.2, live", percentWatched: 93 },
  { videoId: "abcdefghijk", title: 'He said "watch this"', percentWatched: 100 },
];
const rows = parseCsv(buildCsv(videos));
check("comma-title field intact", rows[2][2], "Chopin: Nocturne op.9 No.2, live");
check("quoted-quote field intact", rows[3][2], 'He said "watch this"');

const plan1 = planImport(rows, new Set());
check("round-trip toAdd = all 3", plan1.toAdd, ["dQw4w9WgXcQ", "_OBlgSz8sSM", "abcdefghijk"]);
check("round-trip read/dup/invalid", [plan1.read, plan1.duplicate, plan1.invalid], [3, 0, 0]);

const plan2 = planImport(rows, new Set(["_OBlgSz8sSM"]));
check("dedup drops existing", plan2.toAdd, ["dQw4w9WgXcQ", "abcdefghijk"]);
check("dedup counted", plan2.duplicate, 1);

const messy =
  "videoId,url,title,percentWatched\r\n" +
  ",https://www.youtube.com/watch?v=11111111111,url-only row,0\r\n" +
  "short,https://example.com/nope,bad id and bad url,0\r\n" +
  "22222222222,https://youtu.be/22222222222,valid,50\r\n" +
  "22222222222,https://youtu.be/22222222222,dup within file,50\r\n" +
  "\r\n";
const plan3 = planImport(parseCsv(messy), new Set());
check("url-fallback + valid added", plan3.toAdd, ["11111111111", "22222222222"]);
check("messy counts read/dup/invalid", [plan3.read, plan3.duplicate, plan3.invalid], [4, 1, 1]);

const plan4 = planImport(parseCsv("33333333333,https://youtu.be/33333333333,no header,0\r\n"), new Set());
check("headerless toAdd", plan4.toAdd, ["33333333333"]);

console.log(ok ? "\nALL PASS" : "\nFAILURES");
process.exit(ok ? 0 : 1);

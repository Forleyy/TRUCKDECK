// Keys and chat typing.  node test/keys.mjs         pretend keyboard, nothing is sent to Windows
//                        node test/keys.mjs real    real presses in a small test window, once the PC is idle for 40 s
import { spawn } from "node:child_process";
const real = process.argv[2] === "real";
const sink = real ? spawn("native/build/keysink.exe", ["5"]) : undefined;
const keys = real ? spawn("native/build/gamekeys.exe", ["keysink.exe"]) : spawn("native/build/keytest.exe", ["explorer.exe"]);
let got = "", replies = "";
sink?.stdout.on("data", (d) => (got += d));
keys.stdout.on("data", (d) => (real ? (replies += d) : (got += d)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; real && i < 180 && !/front|busy/.test(got); i++) await wait(500);
if (real && !got.includes("front 1")) { console.log("SKIPPED: the computer is in use, or the test window did not get the focus"); sink.kill(); keys.kill(); process.exit(2); }
const text = "/report Jean-Luc 42, ça va? Été!";
for (const [line, pause] of [["T 9", 200], ["D 88", 300], ["U 88", 100], [`M 89 0 ${text}`, 2500], ["M 89 1 Thanks!", 900], ["D 88", 100]]) { keys.stdin.write(line + "\n"); await wait(pause); }
keys.stdin.end();
await wait(300);
sink?.kill();
const lines = got.trim().split(/\r?\n/), chars = lines.filter((l) => l.startsWith("char")).map((l) => String.fromCharCode(l.split(" ")[1])).join("");
const failures = [];
const expect = (ok, what) => ok || failures.push(what);
expect(lines.includes("down 9 15"), "Tab not received with its scan code");
expect(chars.toLowerCase().includes("y" + text.toLowerCase()) && chars.includes(text), `text received: ${JSON.stringify(chars)}`);
expect(chars.includes("Thanks!\r"), "message not sent with Enter");
expect(!chars.includes(text + "\r"), "/report must not be sent by itself");
expect(lines.filter((l) => l.startsWith("up 88")).length === 2, "a held key was not released");
await new Promise((r) => { const p = spawn("native/build/gamekeys.exe", ["nothing.exe"]); let o = ""; p.stdout.on("data", (d) => (o += d)); p.on("close", () => { expect(o.trim() === "focus", `typed while the game was not in front: ${o}`); r(); }); p.stdin.end("T 9\n"); });
console.log(failures.length ? "FAILED\n- " + failures.join("\n- ") : "OK", replies.trim().split(/\s+/).join(" "));
process.exit(failures.length ? 1 : 0);

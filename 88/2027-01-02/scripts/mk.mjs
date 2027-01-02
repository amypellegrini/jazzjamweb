// Stand-in teaser for real lesson 3: title, subtitle and first paragraph, then both prompts.
import { readFileSync, writeFileSync } from "node:fs";
const f="courses/block-chords/diminished-passing-tones/index.html";
const full=readFileSync(`../pr/_site/${f}`,"utf8");
const a=full.indexOf("<article"), end=full.indexOf("</article>",a);
const p=full.indexOf("  <p>\n",a), cut=full.indexOf("</p>",p)+4;
const buy=`<section class="login-prompt" aria-label="Demo placeholder: buy"><h2>Demo placeholder: buy the course to continue this lesson</h2><p>Buy it once, or subscribe monthly.</p></section>`;
const again=`<section class="login-prompt" aria-label="Demo placeholder: try again"><h2>Demo placeholder: we could not check your purchase</h2><p>Please try again in a moment.</p></section>`;
writeFileSync("full.html",full);
writeFileSync(`../gate-site/${f}`, full.slice(0,cut)+`\n<!-- prompt: buy -->${buy}<!-- prompt: try again ${again} -->\n`+full.slice(end));
writeFileSync("try-again.html", full.slice(0,cut)+`\n${again}\n`+full.slice(end));
writeFileSync("teaser.html", readFileSync(`../gate-site/${f}`,"utf8"));
// Withheld: every distinctive line of the removed part that is nowhere in the teaser
const t=readFileSync("teaser.html","utf8");
const lines=[...new Set(full.slice(cut,end).split("\n").map(s=>s.trim()).filter(s=>s.length>20&&!t.includes(s)))];
writeFileSync("withheld.json",JSON.stringify(lines)); console.log(lines.length,"withheld lines; full",full.length,"teaser",t.length);

import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";

const root = resolve(import.meta.dirname, "..");
const requirePackage = createRequire(import.meta.url);
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const source = readFileSync(file, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const compiledModule = { exports: {} };
  cache.set(file, compiledModule.exports);
  const localRequire = (name) => {
    if (name === "@/lib/supabase") return { supabase: null };
    if (name === "@/lib/notifications") return { sendBrowserNotification() {} };
    if (!name.startsWith(".") && !name.startsWith("@/"))
      return requirePackage(name);
    const base = name.startsWith("@/")
      ? resolve(root, name.slice(2))
      : resolve(dirname(file), name);
    return load([base, `${base}.ts`, `${base}.tsx`].find(existsSync));
  };
  new Function("require", "module", "exports", output)(
    localRequire,
    compiledModule,
    compiledModule.exports,
  );
  cache.set(file, compiledModule.exports);
  return compiledModule.exports;
}

// Run with jsdom via NODE_PATH. The preview fixture never signs in to Supabase.
const { JSDOM } = requirePackage("jsdom");
const dom = new JSDOM("<!doctype html><div id='app'></div>", {
  url: "http://localhost/preview/workflow",
});
globalThis.window = dom.window;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false });
window.HTMLElement.prototype.scrollIntoView = () => {};
const { createRoot } = requirePackage("react-dom/client");
const { act } = React;
const app = createRoot(document.querySelector("#app"));
const Preview = load(resolve(root, "app/preview/workflow/page.tsx")).default;
await act(async () => app.render(React.createElement(Preview)));
const label = (n) => n.getAttribute("aria-label") || n.textContent.trim();
const click = async (pattern) => {
  const el = [...document.querySelectorAll("button")].find((n) =>
    pattern.test(label(n)),
  );
  assert.ok(el, "Missing " + pattern);
  await act(async () => el.click());
};
const change = async (name, value) => {
  const el = document.querySelector('[aria-label="' + name + '"]');
  assert.ok(el, "Missing " + name);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(el),
      "value",
    ).set.call(el, value);
    el.dispatchEvent(
      new window.Event(el.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      }),
    );
  });
};
const view = () => document.body.textContent;
await click(/^Request changes$/);
await change("Requested changes", "Check 2 mm gap");
await click(/^Send feedback$/);
await change("Preview role", "1");
assert.match(view(), /Check 2 mm gap/);
assert.doesNotMatch(view(), /Approve task/);
await click(/^Resubmit task/);
await change("Preview role", "0");
await click(/^Approve task/);
await click(/^Full projects/);
assert.match(view(), /Portable speaker/);
await click(/^Messages,/);
await click(/Zain Khan/);
await change("Message", "Please send an update");
await click(/^Send message/);
await click(/^Minimize messages/);
await click(/^Messages,/);
assert.match(view(), /Please send an update/);
await change("Preview role", "2");
await click(/^Messages,/);
assert.doesNotMatch(view(), /Please send an update/);
await change("Preview role", "1");
await click(/^Messages, 1 unread/);
await click(/Sara Ali/);
assert.match(view(), /Please send an update/);
await click(/^Studio assistant$/);
await change("Ask assistant", "task banao verify profile kal");
await click(/^Confirm personal task$/);
assert.match(view(), /verify profile/i);
await act(async () => app.unmount());
console.log(
  "PASS role handoff, feedback, separate project queue, minimize/reopen, private chats, unread counts and assistant confirmation",
);

// API agent tests use a deliberately over-inclusive local fixture to exercise role scoping.
const {runBuiltinStudioAgent}=load(resolve(root,"lib/ai/studio-agent.ts"));
const fixture={
  tasks:[
    {id:"a",assignee_id:"me",project_id:"p",title:"Review shell",status:"in_progress"},
    {id:"b",assignee_id:"other",project_id:"p",title:"Hidden task",status:"in_progress"},
    {id:"c",assignee_id:"me",project_id:null,title:"Read brief",status:"in_progress"}
  ],
  projects:[{id:"p",name:"Enclosure",leader_id:"lead",status:"in_progress"}],
  users:[{id:"me",name:"Test"},{id:"other",name:"Another"}],
  project_members:[{project_id:"p",user_id:"me"}]
};
const ask=query=>runBuiltinStudioAgent({query,userProfileId:"me",userRole:"Team Member",userName:"Test",
  supabase:{from:key=>({select(){return this},eq(){return this},order(){return this},data:fixture[key]})}
});
const mine=await ask("mere tasks");
assert.match(mine.text,/Review shell/);
assert.doesNotMatch(mine.text,/Hidden task/);
assert.equal((await ask("task banao check drawing kal")).proposedAction.assigneeId,"me");
assert.equal((await ask("submit for review Review shell")).proposedAction.taskId,"a");
assert.equal((await ask("submit task Hidden task")).proposedAction,null);
assert.equal((await ask("reschedule")).proposedAction,null);
assert.equal((await ask("reschedule Review shell to 2027-02-12")).proposedAction,null);
assert.equal((await ask("reschedule Read brief to 2027-02-12")).proposedAction.taskId,"c");
console.log("PASS scoped assistant prompts and exact task matching");

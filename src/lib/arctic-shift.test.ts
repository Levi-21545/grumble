import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { checkArcticShift } from "./arctic-shift.ts";

// Everything here talks to a fake server on localhost, never to Arctic Shift.

const SECRET = "some_reddit_author";
const POSTS = JSON.stringify({ data: [{ id: "abc", author: SECRET, title: SECRET }] });
const TREE = JSON.stringify({ data: [{ kind: "t1", data: { id: "def", author: SECRET, body: SECRET } }] });
const DOWN = JSON.stringify({ data: null, error: "Technical difficulties" });

type Reply = { status?: number; body?: string; hang?: "headers" | "body"; drop?: boolean };
const posts: Reply = { body: POSTS };
const tree: Reply = { body: TREE };

async function check(postsReply: Reply, treeReply: Reply) {
  const requests: { url: string; agent?: string }[] = [];
  const handler: RequestListener = (req, res) => {
    requests.push({ url: req.url ?? "", agent: req.headers["user-agent"] });
    const reply = req.url?.startsWith("/comments/tree") ? treeReply : postsReply;
    if (reply.drop) return void req.socket.destroy();
    if (reply.hang === "headers") return;
    res.writeHead(reply.status ?? 200, { "Content-Type": "application/json" });
    if (reply.hang === "body") return void res.write('{"data":[');
    res.end(reply.body ?? "");
  };
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const { port } = server.address() as AddressInfo;
    const health = await checkArcticShift({ baseUrl: `http://127.0.0.1:${port}`, timeoutMs: 200, pauseMs: 0 });
    assert.equal(requests.length, 2, "always two requests, no retries");
    assert.ok(!JSON.stringify(health).includes(SECRET), "nothing from a 200 body leaks");
    return { ...health, requests };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("both 200 with data: up", async () => {
  const { state, probes, requests } = await check(posts, tree);
  assert.equal(state, "up");
  assert.deepEqual(probes.map((p) => [p.name, p.status, p.usable, p.error]), [
    ["posts/search", 200, true, undefined],
    ["comments/tree", 200, true, undefined],
  ]);
  assert.equal(requests[0].url, "/posts/search?subreddit=smallbusiness&limit=1");
  assert.match(requests[1].url, /^\/comments\/tree\?link_id=t3_/);
  assert.doesNotMatch(requests[0].agent ?? "", /grumble|@/i);
});

test("one 200 and one 500: partial", async () => {
  const { state, probes } = await check(posts, { status: 500, body: DOWN });
  assert.equal(state, "partial");
  assert.deepEqual(probes.map((p) => p.usable), [true, false]);
});

test("both 500: down, with the error body", async () => {
  const { state, probes } = await check({ status: 500, body: DOWN }, { status: 500, body: DOWN });
  assert.equal(state, "down");
  for (const p of probes) {
    assert.equal(p.status, 500);
    assert.match(p.error ?? "", /Technical difficulties/);
  }
});

test("HTTP error bodies: long ones are cut, empty ones are fine", async () => {
  const { state, probes } = await check({ status: 502, body: `<html>${"x".repeat(5000)}` }, { status: 503 });
  assert.equal(state, "down");
  assert.equal(probes[0].error?.length, 300);
  assert.equal(probes[1].error, "empty body");
});

test("timeout before the headers: down", async () => {
  const { state, probes } = await check({ hang: "headers" }, { hang: "headers" });
  assert.equal(state, "down");
  assert.deepEqual(probes.map((p) => [p.status, p.error]), Array(2).fill([null, "timeout after 200 ms"]));
});

test("timeout in the middle of a 200 body: not up", async () => {
  const { state, probes } = await check({ hang: "body" }, tree);
  assert.equal(state, "partial");
  assert.equal(probes[0].error, "timeout after 200 ms");
});

test("network error: down", async () => {
  const { state, probes } = await check({ drop: true }, { drop: true });
  assert.equal(state, "down");
  for (const p of probes) assert.match(p.error ?? "", /^network error: /);
});

for (const [label, body, error] of [
  ["an error", DOWN, "200 with an error in the body"],
  ["an empty body", "", "200 with a body that is not JSON"],
  ["HTML", `<html>${SECRET}`, "200 with a body that is not JSON"],
  ["text that JSON.parse would quote", SECRET, "200 with a body that is not JSON"],
  ["null", "null", "200 without a data list"],
  ["an empty list", '{"data":[]}', "200 with no data"],
  ["the wrong shape", `{"data":["${SECRET}"]}`, "200 with data in an unexpected shape"],
]) {
  test(`both 200 with ${label}: not up`, async () => {
    const { state, probes } = await check({ body }, { body });
    assert.equal(state, "partial");
    assert.deepEqual(probes.map((p) => [p.usable, p.error]), Array(2).fill([false, error]));
  });
}

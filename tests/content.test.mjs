import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../src/content.js", import.meta.url), "utf8");

test("skips an ad and restores the original player settings only once", () => {
  const video = { muted: false, playbackRate: 1.5, duration: 30, currentTime: 0 };
  const classes = new Set(["ad-showing"]);
  const counts = [];
  let clicks = 0;
  let tick;
  const player = {
    classList: { contains: (name) => classes.has(name) },
    querySelector(selector) {
      if (selector === "video") return video;
      if (selector.includes(".ytp-skip-ad-button")) return { click: () => clicks++ };
      return null;
    },
  };

  vm.runInNewContext(source, {
    document: {
      documentElement: { dataset: {} },
      querySelector: (selector) => selector.includes("#movie_player") ? player : null,
    },
    chrome: {
      storage: { local: { get: async (defaults) => defaults }, onChanged: { addListener() {} } },
      runtime: { sendMessage: async ({ key }) => counts.push(key) },
    },
    window: { addEventListener() {} },
    setInterval(callback) { tick = callback; },
  });

  tick();
  assert.equal(video.muted, true);
  assert.equal(video.playbackRate, 16);
  assert.equal(video.currentTime, 29.9);
  assert.equal(clicks, 1);
  tick(); // A second poll must not replace the saved settings.
  assert.deepEqual(counts, []);

  classes.delete("ad-showing");
  tick();
  assert.equal(video.muted, false);
  assert.equal(video.playbackRate, 1.5);
  tick();
  assert.deepEqual(counts, ["adsSkipped"]);
});

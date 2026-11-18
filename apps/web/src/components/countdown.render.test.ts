import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CountdownBar, type CountdownLeft } from "./Countdown";

const html = (left: CountdownLeft) => renderToStaticMarkup(createElement(CountdownBar, { left, label: "round ends in" }));

// design §15.6: the countdown bar drains as the window runs out.
describe("countdown bar", () => {
  it("drains in fractions of a percent, so a long window moves smoothly instead of in whole-percent steps", () => {
    expect(html({ text: "4:59", share: 0.99667 })).toContain("--left:99.67%");
  });

  it("stays between empty and full", () => {
    expect(html({ text: "0:00", share: -0.2 })).toContain("--left:0%");
    expect(html({ text: "5:00", share: 1.3 })).toContain("--left:100%");
  });

  it("stops its hatch marching only while the window is paused", () => {
    expect(html({ text: "2:00", share: 0.4 })).not.toContain("is-paused");
    expect(html({ text: "2:00", share: 0.4, paused: true })).toContain('class="countdown__bar is-paused"');
  });
});

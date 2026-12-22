import { describe, expect, it } from "vitest";
import { bottomGap } from "@/lib/bottom-gap";

const ok = { fullHeight: 956, innerHeight: 956, visualHeight: 956, offsetTop: 0, scale: 1, editing: false };

describe("alt çubuk boşluğu (iOS klavye sonrası)", () => {
  it("pencere tamsa düzeltme yok", () => expect(bottomGap(ok)).toBe(0));
  it("pencere klavye kadar kısa kaldıysa fark kadar iner", () =>
    expect(bottomGap({ ...ok, innerHeight: 624, visualHeight: 624 })).toBe(332));
  it("pencere tam ama kaymışsa kayma kadar iner", () => expect(bottomGap({ ...ok, offsetTop: 332 })).toBe(332));
  it("kısalma ve kayma toplanmaz (WebKit 329518)", () =>
    expect(bottomGap({ ...ok, fullHeight: 812, innerHeight: 761, visualHeight: 761, offsetTop: 47 })).toBe(51));
  it("yazarken ve yakınlaştırmada dokunmaz", () => {
    expect(bottomGap({ ...ok, innerHeight: 624, visualHeight: 624, editing: true })).toBe(0);
    expect(bottomGap({ ...ok, visualHeight: 478, scale: 2 })).toBe(0);
  });
  it("küçük oynamalar ve çok büyük farklar düzeltilmez", () => {
    expect(bottomGap({ ...ok, innerHeight: 950 })).toBe(0);
    expect(bottomGap({ ...ok, innerHeight: 400, visualHeight: 400 })).toBe(0);
  });
});

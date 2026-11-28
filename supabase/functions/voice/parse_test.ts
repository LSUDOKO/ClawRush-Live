import { assertEquals } from "jsr:@std/assert@1";
import { type Command, parseCommands } from "./parse.ts";

const m = (dx: number, dz: number): Command => ({ type: "move", dx, dz });
const drop: Command = { type: "drop" };

Deno.test("plain directions are one 80-unit step each", () => {
  assertEquals(parseCommands("Left, left."), [m(-80, 0), m(-80, 0)]);
  assertEquals(parseCommands("Up!"), [m(0, -80)]);
  assertEquals(parseCommands("forward backwards"), [m(0, 80), m(0, -80)]);
});

Deno.test("Scribe homophones still steer (write/rite = right)", () => {
  assertEquals(parseCommands("write"), [m(80, 0)]);
  assertEquals(parseCommands("rite"), [m(80, 0)]);
});

Deno.test("size words before or after the direction", () => {
  assertEquals(parseCommands("move right a lot"), [m(240, 0)]);
  assertEquals(parseCommands("a little left then down"), [m(-40, 0), m(0, 80)]);
  assertEquals(parseCommands("go far back and forward a bit, drop it"), [m(0, -240), m(0, 40), drop]);
});

Deno.test("counts multiply the previous move; digits are capped at 12", () => {
  assertEquals(parseCommands("right three times"), [m(240, 0)]);
  assertEquals(parseCommands("left 99"), [m(-960, 0)]);
  assertEquals(parseCommands("three"), []); // a count with nothing to multiply is ignored
});

Deno.test("the measured live Scribe transcript parses to the expected 4 commands", () => {
  assertEquals(parseCommands("Left, left, forward a little, drop"), [m(-80, 0), m(-80, 0), m(0, 40), drop]);
});

Deno.test("nothing after a drop is executed", () => {
  assertEquals(parseCommands("right three times, grab, left"), [m(240, 0), drop]);
  assertEquals(parseCommands("drop drop"), [drop]);
});

Deno.test("junk, empty and non-English input gives no commands", () => {
  assertEquals(parseCommands(""), []);
  assertEquals(parseCommands("hello there"), []);
  assertEquals(parseCommands("¿dónde está? 🎮 <script>"), []);
});

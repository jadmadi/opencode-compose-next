// The command attaches the compose-next skill and forwards text and files to
// the session prompt.
import { mock } from "bun:test";
import { assert, choice, host, test } from "@anomaly/tear/mbt";

mock.module("@opencode/plugin", () => ({
  Plugin: { define: <T>(value: T): T => value },
}));
const plugin = (await import("./compose-next.ts")).default;

type Act =
  | { op: "invoke"; text?: string; withFile?: boolean; delivery?: "steer" | "queue" }
  | { op: "noop" };
type Reply = { ok: boolean; error?: string };
interface Snap { last?: any; count: number }
interface State { count: number }

const composeHost = host<{ commands: any[]; prompts: any[]; skills: string[] }, Act, Reply, Snap>({
  async open() {
    const commands: any[] = [];
    const prompts: any[] = [];
    const skills = ["compose-next"];
    const ctx: any = {
      skill: { list: async () => ({ location: {}, data: skills.map((id) => ({ id })) }) },
      command: { transform: (cb: any) => cb({ add: (definition: any) => commands.push(definition) }) },
      session: { prompt: async (input: any) => void prompts.push(input) },
    };
    await (plugin as any).setup(ctx);
    return { commands, prompts, skills };
  },
  async act(app, action) {
    if (action.op === "noop") return { ok: true };
    const command = app.commands.find((entry) => entry.name === "compose-next");
    const prompt: any = {};
    if (action.text !== undefined) prompt.text = action.text;
    if (action.withFile) prompt.files = [{ uri: "file:///a.md" }];
    try {
      await command.execute({ sessionID: "ses_1", prompt, delivery: action.delivery ?? "steer" });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  },
  observe(app) {
    return { last: app.prompts[app.prompts.length - 1], count: app.prompts.length };
  },
});

export default test<Act, State, { compose: typeof composeHost }>({
  id: "compose-next-forward",
  description: "compose-next forwards prompt text, files, skill, and delivery",
  maxSteps: 8,
  hosts: { compose: composeHost },
  state: () => ({ count: 0 }),
  choices() {
    return [
      choice<Act>({ op: "invoke", text: "Add a login page" }, 2),
      choice<Act>({ op: "invoke", text: "   ", withFile: true }),
      choice<Act>({ op: "invoke", withFile: true, delivery: "queue" }),
      choice<Act>({ op: "noop" }),
    ];
  },
  act(w, a) {
    w.hosts.compose.send(a);
  },
  reply(w, sent, reply) {
    const r = reply as Reply;
    assert(r.ok, "invoke-ok", r.error ?? "");
    if (sent.action.op === "invoke") w.state.count += 1;
  },
  check(w) {
    assert(w.snapshots.compose.count === w.state.count, "prompt-count", `sent ${w.state.count}, prompts ${w.snapshots.compose.count}`);
    if (w.snapshots.compose.last) {
      const last = w.snapshots.compose.last;
      assert(last.sessionID === "ses_1", "session-id", JSON.stringify(last));
      assert(typeof last.text === "string" && last.text.trim().length > 0, "nonempty-text", JSON.stringify(last));
      assert(Array.isArray(last.files), "files-array", JSON.stringify(last));
      assert(last.skills?.[0]?.id === "compose-next", "skill-attached", JSON.stringify(last));
      assert(last.delivery === "steer" || last.delivery === "queue", "delivery-present", JSON.stringify(last));
    }
  },
});

// Which groups are measured, and what each one is really about.
//
// LEV-28 groups join pains by subject, so a group often holds outliers. The core below was written by hand after
// reading every member: one pain, and the links of the members that share it. Links are used, not ids, because
// they survive a reload of lab.pains.
import { db } from "../../lib/db";

// The rule: 3 or more voices, and not named "Mixed:". Two smaller groups are added on purpose:
// 62 (bank transactions) and 77 (context lost across platforms) were among the best leads of LEV-28, and LEV-30 needs 77.
export const MIN_VOICES = 3;
export const EXTRA_IDS = [62, 77];

// `catalog` and `web` replace the LLM's search where reading it showed a wrong or too broad category.
type Core = { pain: string; who: string; links: number[]; note?: string; catalog?: string; web?: string };
export const CORES: Record<number, Core> = {
  47: { who: "IT and security administrators", links: [42397763, 36150530, 36155958],
    pain: "Security tools do not integrate with each other and take too much manual work to deploy and administer across all devices and accounts",
    note: "Out: remediation priorities, slow patching, an abandoned tool" },
  48: { who: "software teams", catalog: "code documentation", links: [39370416, 39370477],
    pain: "Team documentation is spread over several systems and disconnected from the code it describes",
    note: "Both members come from one thread: a single voice. Out: choosing libraries, onboarding guides, LangChain docs" },
  49: { who: "laptop owners", catalog: "battery sleep", web: "tool to fix laptop sleep battery drain modern standby linux windows", links: [36772021, 47242318],
    pain: "The laptop does not sleep and wake up properly: the battery drains while asleep or a device stops working after waking, and it needs a manual fix",
    note: "Out: slow MDM, smart home devices" },
  50: { who: "people who work with many AI chats or agents", catalog: "ai chats", links: [50420719, 50420851, 40820852],
    pain: "Many AI chat and agent sessions run at once, and there is no single place to see, organize and search them all",
    note: "Out: portable mini-apps" },
  51: { who: "system administrators", catalog: "ssh manager", links: [50783433, 48916692],
    pain: "Connection settings for many SSH or VPN hosts have to be written and updated by hand, host by host",
    note: "Loose pair: one rewrites an SSH config, the other declares VPN peers. Out: enforcing a hardware key" },
  53: { who: "software and database developers", catalog: "er diagram", links: [48531805, 39959979],
    pain: "There is no easy way to get an ER diagram from a database that already exists; the diagram is drawn by hand",
    note: "Out: converting Postgres to SQLite" },
  55: { who: "developers using AI coding agents", catalog: "claude code", web: "auto resume claude code when usage limit resets tool", links: [47436574, 47879909],
    pain: "An AI coding agent stops in the middle of unattended work, because the usage quota ran out or its permissions were reset, and a person has to resume it",
    note: "Out: company policy blocking automation" },
  58: { who: "software developers", catalog: "supply chain security", web: "delay new npm package versions minimum release age block malicious packages", links: [45184234, 47739113],
    pain: "Third-party packages have to be checked by hand to avoid a supply chain attack: new versions cannot be held back automatically and vendored code cannot be verified against the lockfile",
    note: "Out: a database of file hashes" },
  62: { who: "people who track their personal finances", catalog: "bank transactions", links: [43565537, 48477196],
    pain: "Bank transactions have to be downloaded by hand from every account, because many banks offer no API" },
  77: { who: "product and software teams", catalog: "enterprise search", links: [39370498, 44254716],
    pain: "Context and knowledge are lost because the information is scattered over many work platforms and cannot be found in one place",
    note: "One of its two threads is also the thread of group 48" },
};

export type Member = { pain_id: number; conversation: string; niche: string | null; who: string; pain: string; workaround: string | null; link: string; quote: string };
export type Group = { id: number; name: string; voices: number; core: Core; members: Member[]; coreMembers: Member[] };

export async function loadGroups(only?: number[]): Promise<Group[]> {
  const { rows } = await db().query(
    `select id::int, name, voices from lab.chosen_clusters
     where (voices >= $1 and name not like 'Mixed:%') or id = any($2) order by voices desc, id`, [MIN_VOICES, EXTRA_IDS]);
  const groups: Group[] = [];
  for (const g of rows) {
    if (only?.length && !only.includes(g.id)) continue;
    const core = CORES[g.id];
    if (!core) throw new Error(`Group ${g.id} (${g.name}) has no core pain yet: read its members and add it to CORES.`);
    const { rows: members } = await db().query(
      `select pain_id::int, conversation, niche, who, pain, current_workaround as workaround, link, evidence_quote as quote
       from lab.chosen_cluster_pains where cluster_id = $1 order by pain_id`, [g.id]);
    const coreMembers = (members as Member[]).filter((m) => core.links.some((id) => m.link.endsWith(`id=${id}`)));
    if (coreMembers.length !== core.links.length) throw new Error(`Group ${g.id} changed: its core members are not all there any more.`);
    groups.push({ ...g, core, members, coreMembers });
  }
  return groups;
}

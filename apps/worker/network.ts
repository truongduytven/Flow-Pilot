import { lookup } from "node:dns/promises";
import ip from "ipaddr.js";
import { Agent, fetch as send } from "undici";
import { adapter, type Http } from "../../packages/engine";
import { type Dict } from "../../packages/contracts";
import nodemailer from "nodemailer";
export function permittedAddress(address: string) {
  const addr = ip.process(address);
  return (
    addr.range() === "unicast" &&
    !(addr.kind() === "ipv6" && !addr.match(ip.parse("2000::") as any, 3))
  );
}
export const secure: Http = async (r, s) => {
  const u = new URL(r.url);
  if (
    u.protocol !== "https:" ||
    !process.env.WORKER_ALLOWED_ORIGINS?.split(",").includes(u.origin) ||
    ip.isValid(u.hostname.replace(/[\[\]]/g, ""))
  )
    throw Error("Đích bị chặn");
  const addresses = await lookup(u.hostname, { all: true });
  if (!addresses.length || addresses.some((a) => !permittedAddress(a.address)))
    throw Error("IP bị chặn");
  const dispatcher = new Agent({
    connect: {
      lookup: (host, opts, cb) => {
        if (host !== u.hostname) throw Error("Host khác");
        const a = addresses[0];
        if (opts.all) (cb as any)(null, [a]);
        else cb(null, a.address, a.family);
      },
    },
  });
  try {
    return await adapter(((url: string, init: any) =>
      send(url, {
        ...init,
        dispatcher,
        redirect: "error",
      })) as unknown as typeof fetch)(r, s);
  } finally {
    await dispatcher.close();
  }
};
export async function notify(
  summary: Dict,
  post: typeof fetch = fetch,
  mail = nodemailer.createTransport,
) {
  const e = process.env,
    text =
      "FlowPilot · " +
      JSON.stringify({
        caseNo: summary.caseNo,
        steps: summary.steps,
        status: summary.status,
      });
  if (e.TELEGRAM_TOKEN && e.TELEGRAM_CHAT) {
    const res = await post(
      "https://api.telegram.org/bot" + e.TELEGRAM_TOKEN + "/sendMessage",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: e.TELEGRAM_CHAT, text }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) throw Error("Telegram không gửi được");
  } else if (e.SMTP_URL && e.MAIL_TO && e.MAIL_FROM)
    await mail(e.SMTP_URL).sendMail({
      from: e.MAIL_FROM,
      to: e.MAIL_TO,
      subject: "FlowPilot",
      text,
    });
  else throw Error("Chưa đặt đích thông báo");
}

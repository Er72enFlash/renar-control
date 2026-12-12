// Ready-made replies to leads. Stored in D1 `templates` (kind = lead_reply); these are the
// starting set, written once when the table has none. Placeholders in {curly braces}.

export const BOOKING_LINK = 'https://cal.com/renarstudio/proje-on-degerlendirmesi';

export interface ReplyTemplate {
  id: string;
  name: string;
  language: 'tr' | 'en';
  subject: string | null;
  body: string;
  position: number;
}

/** Which starting template suits a lead best, by key. */
export type ReplyKey = 'first' | 'demo' | 'call' | 'followup' | 'quote' | 'payment' | 'mail';

/** `v`: the seed version that added it, so new starting texts reach a database that already has some. */
export const DEFAULT_REPLIES: Array<Omit<ReplyTemplate, 'id'> & { key: ReplyKey; v?: number }> = [
  {
    key: 'first', language: 'tr', position: 0, name: 'İlk yanıt',
    subject: 'Talebiniz hakkında · Renar Studio',
    body: 'Merhaba {first_name},\n\nRenar Studio’ya yazdığınız için teşekkürler. Talebinizi okudum{about}.\n\nSize en doğru öneriyi yapabilmem için 20 dakikalık ücretsiz bir görüntülü görüşme yapalım mı? Uygun saati buradan seçebilirsiniz:\n{booking_link}\n\nİsterseniz buradan yazışarak da devam edebiliriz.\n\nSevgiler,\nEren\nRenar Studio',
  },
  {
    key: 'first', language: 'en', position: 0, name: 'First reply',
    subject: 'About your request · Renar Studio',
    body: 'Hi {first_name},\n\nThanks for reaching out to Renar Studio. I’ve read your request{about}.\n\nTo give you the right advice, shall we have a free 20-minute video call? You can pick a time here:\n{booking_link}\n\nOr we can simply continue by message.\n\nBest,\nEren\nRenar Studio',
  },
  {
    key: 'demo', language: 'tr', position: 1, name: 'Demo sonrası',
    subject: 'Demoyu denediniz · Renar Studio',
    body: 'Merhaba {first_name},\n\nDemomuzu denediğinizi gördüm, teşekkürler! Aynı sistemi sizin işletmenize göre kurabiliriz.\n\nNasıl çalıştığınızı anlatırsanız size neyin en çok zaman kazandıracağını söyleyebilirim. 20 dakikalık ücretsiz görüşme için:\n{booking_link}\n\nSevgiler,\nEren\nRenar Studio',
  },
  {
    key: 'demo', language: 'en', position: 1, name: 'After the demo',
    subject: 'You tried our demo · Renar Studio',
    body: 'Hi {first_name},\n\nI saw you tried our demo, thank you! We can build the same system around your business.\n\nIf you tell me how you work today, I can tell you what would save you the most time. Free 20-minute call:\n{booking_link}\n\nBest,\nEren\nRenar Studio',
  },
  {
    key: 'call', language: 'tr', position: 2, name: 'Görüşme hatırlatma',
    subject: 'Görüşmemiz · Renar Studio',
    body: 'Merhaba {first_name},\n\nGörüşmemizi sabırsızlıkla bekliyorum. Varsa web sitenizi ve en çok zaman alan işinizi önceden paylaşırsanız görüşmeyi daha verimli geçiririz.\n\nSaat değiştirmek isterseniz:\n{booking_link}\n\nSevgiler,\nEren',
  },
  {
    key: 'call', language: 'en', position: 2, name: 'Call reminder',
    subject: 'Our call · Renar Studio',
    body: 'Hi {first_name},\n\nLooking forward to our call. If you share your website and the task that takes you the most time beforehand, we’ll get more out of it.\n\nTo change the time:\n{booking_link}\n\nBest,\nEren',
  },
  {
    key: 'followup', language: 'tr', position: 3, name: 'Takip',
    subject: 'Kısa bir hatırlatma · Renar Studio',
    body: 'Merhaba {first_name},\n\nGeçen mesajıma dönüş fırsatınız olmadı sanırım, sorun değil. Hâlâ ilgileniyorsanız tek bir yanıt yeterli, gerisini ben ayarlarım.\n\nSevgiler,\nEren\nRenar Studio',
  },
  {
    key: 'followup', language: 'en', position: 3, name: 'Follow-up',
    subject: 'A quick follow-up · Renar Studio',
    body: 'Hi {first_name},\n\nI guess you haven’t had a chance to reply to my last message, no problem. If you’re still interested, one reply is enough and I’ll take care of the rest.\n\nBest,\nEren\nRenar Studio',
  },
  {
    key: 'quote', language: 'tr', position: 4, v: 2, name: 'Teklif takibi',
    subject: '{quote_number} numaralı teklif · Renar Studio',
    body: 'Merhaba {first_name},\n\nGönderdiğim {quote_number} numaralı teklifi inceleme fırsatınız oldu mu? Aklınıza takılan bir şey varsa kısaca yazmanız yeterli. İsterseniz 15 dakikalık bir görüşmede birlikte de üzerinden geçebiliriz:\n{booking_link}\n\nTeklif {valid_until} tarihine kadar geçerli.\n\nSevgiler,\nEren\nRenar Studio',
  },
  {
    key: 'quote', language: 'en', position: 4, v: 2, name: 'Quote follow-up',
    subject: 'Proposal {quote_number} · Renar Studio',
    body: 'Hi {first_name},\n\nHave you had a chance to look at proposal {quote_number}? If anything is unclear, a short reply is enough, or we can go through it together in a 15-minute call:\n{booking_link}\n\nThe proposal is valid until {valid_until}.\n\nBest,\nEren\nRenar Studio',
  },
  {
    key: 'payment', language: 'tr', position: 5, v: 3, name: 'Ödeme hatırlatma',
    subject: 'Ödeme hatırlatması · Renar Studio',
    body: 'Merhaba {first_name},\n\nKısa bir ödeme hatırlatması: {payment_label}, {amount}.\nSon ödeme tarihi: {due_date}\n\nÖdemeyi yaptıysanız bu mesajı dikkate almayın, teşekkür ederim. Bir sorun varsa yazmanız yeterli, birlikte çözeriz.\n\nSevgiler,\nEren\nRenar Studio',
  },
  {
    key: 'payment', language: 'en', position: 5, v: 3, name: 'Payment reminder',
    subject: 'Payment reminder · Renar Studio',
    body: 'Hi {first_name},\n\nA friendly reminder about this payment: {payment_label}, {amount}.\nDue date: {due_date}\n\nIf you have already paid, please ignore this message, and thank you. If anything is unclear, just reply and we will sort it out.\n\nBest,\nEren\nRenar Studio',
  },
  {
    key: 'mail', language: 'tr', position: 6, v: 4, name: 'Kısa yanıt',
    subject: 'Renar Studio',
    body: 'Merhaba {first_name},\n\nMesajınız için teşekkürler.\n\nSevgiler,\nEren\nRenar Studio',
  },
  {
    key: 'mail', language: 'en', position: 6, v: 4, name: 'Short reply',
    subject: 'Renar Studio',
    body: 'Hi {first_name},\n\nThanks for your message.\n\nBest,\nEren\nRenar Studio',
  },
];

export const REPLY_SEED_VERSION = Math.max(...DEFAULT_REPLIES.map((r) => r.v ?? 1));

export interface ReplyVars {
  name: string;
  company?: string | null;
  sector?: string | null;
  language: 'tr' | 'en';
}

/**
 * Fill {placeholders}. Unknown ones stay as typed so Eren sees them.
 * A line that uses an `extra` value given as '' is dropped (e.g. no valid-until date → no "valid until" line).
 */
export function fillReply(text: string, v: ReplyVars, extra: Record<string, string> = {}): string {
  const first = v.name.trim().split(/\s+/)[0] ?? v.name;
  const topic = v.company || v.sector;
  const about = topic ? ` (${topic})` : '';
  const map: Record<string, string> = {
    name: v.name.trim(),
    first_name: first ? first.charAt(0).toLocaleUpperCase(v.language === 'tr' ? 'tr-TR' : 'en-GB') + first.slice(1) : '',
    company: v.company ?? '',
    sector: v.sector ?? '',
    about,
    booking_link: BOOKING_LINK,
    ...extra,
  };
  const empty = Object.keys(extra).filter((k) => extra[k] === '');
  return text
    .split('\n')
    .filter((line) => !empty.some((k) => line.includes(`{${k}}`)))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in map ? map[k] : m));
}

/** The best starting template for where the lead is. */
export function suggestReply(l: { source: string; stage: string; call_at: number | null; first_reply_at: number | null }, hasQuote = false): ReplyKey {
  if (l.call_at && l.call_at > Date.now()) return 'call';
  if (hasQuote) return 'quote';
  if (l.stage === 'call') return 'call';
  if (l.first_reply_at) return 'followup';
  if (l.source === 'demo') return 'demo';
  return 'first';
}

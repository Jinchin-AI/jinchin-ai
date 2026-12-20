// The supplier's reply, pasted from an email: names and contacts are taken out before the AI reads it.
import { maskText, type MaskResult } from "./mask";

const HEADER = /^[\s>]*(?:from|to|cc|bcc|sent|date|subject|发件人|收件人|抄送|发送时间|日期|主题)\s*[:：].*$/i;
const HELLO = /^[\s>]*(?:(?:dear|hi|hello)(?:\s+[\p{L}.]+){1,4}\s*[,!:]|尊敬的.{1,20}[,，:：])\s*$/iu;
const BYE = /^[\s>]*(?:(?:best|kind|warm|with best)?\s*regards|sincerely|yours\s+(?:truly|faithfully|sincerely)|best wishes|此致|敬礼|祝好|顺祝商祺)[\s,.!，。！]*$/i;
const SIGNATURE_LINES = 6;

/** Email headers, the greeting and the signature. Product lines and answers stay, also when they are in quoted text. */
export function maskReply(input: string): MaskResult {
  let hidden = 0;
  let left = 0; // lines of a signature still to take out
  const kept = input.split(/\r?\n/).map((line) => {
    if (BYE.test(line)) {
      left = SIGNATURE_LINES;
      return line;
    }
    // A numbered answer or an older message ends the signature.
    if (left > 0 && /^\s*(?:>|\d{1,3}\s*[.)、:]|on .+ wrote|line\s*\d|第\s*\d|-{3,})/i.test(line)) left = 0;
    if (!line.trim()) return line;
    if (left > 0 || HEADER.test(line) || HELLO.test(line)) {
      if (left > 0) left--;
      hidden++;
      return "[НУУЦ МӨР]";
    }
    return line;
  });
  const masked = maskText(kept.join("\n"));
  return { text: masked.text, hidden: hidden + masked.hidden };
}

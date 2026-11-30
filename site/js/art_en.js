/* English interface words for the English reading page of an article (/en/article/<id>/). The rest of the site is Arabic only (the Sheikh's request), so this is a small
   fixed set, not a language engine. The article's own English text always comes from the Sheikh's team (portal «الفتاوى والمقالات» → English translation); nothing here
   translates any content. The site name is the team's own English wording. Months: Hijri, spelled as the team spells «Jumada al-Akhirah». */
export const EN = {
  siteName: "Official Website of Shaykh Wasiullah ibn Muhammad Abbas",
  skip: "Skip to content", home: "Arabic website", arabic: "العربية", arabicAria: "Read the Arabic original",
  fatwa: "Fatwa", article: "Article", question: "Question", answer: "Answer", source: "Source",
  share: "Share", shareOn: n => `Share on ${n}`, copy: "Copy link", copied: "Link copied", print: "Print",
  related: "Related lessons (in Arabic)", theme: "Switch light / dark mode",
  net: { whatsapp: "WhatsApp", telegram: "Telegram", x: "X", facebook: "Facebook" },
  footer: "The lessons, lectures and books on this website are in Arabic.", footerLink: "Go to the Arabic website",
  readEnglish: "Read in English", tagEnglish: "English",
  months: ["Muharram", "Safar", "Rabi‘ al-Awwal", "Rabi‘ al-Thani", "Jumada al-Ula", "Jumada al-Akhirah", "Rajab", "Sha‘ban", "Ramadan", "Shawwal", "Dhu al-Qa‘dah", "Dhu al-Hijjah"],
};
export const hijriEn = hd => { const m = /^(\d{3,4})-(\d{1,2})-(\d{1,2})$/.exec(String(hd || "")); return m ? `${+m[3]} ${EN.months[+m[2] - 1]} ${+m[1]} AH` : ""; };   // "1448-6-19" -> "19 Jumada al-Akhirah 1448 AH"

// The course: every word once (hanzi, pinyin with tone marks, English), then two tracks of units.
// A unit holds 2 or 3 short lessons; a lesson teaches 3 to 6 words, may carry a tip card and sentences to build.
// Sentences only use words the learner has met by then (tests/course.test.js checks every one).
"use strict";
const WORDS = [
  // Everyday
  ["你好", "nǐ hǎo", "hello"], ["再见", "zàijiàn", "goodbye"], ["谢谢", "xièxie", "thank you"], ["不客气", "bú kèqi", "you're welcome"],
  ["对不起", "duìbuqǐ", "sorry"], ["没关系", "méi guānxi", "it's okay"], ["早上好", "zǎoshang hǎo", "good morning"], ["晚安", "wǎn'ān", "good night"],
  ["一", "yī", "one"], ["二", "èr", "two"], ["三", "sān", "three"], ["四", "sì", "four"], ["五", "wǔ", "five"],
  ["六", "liù", "six"], ["七", "qī", "seven"], ["八", "bā", "eight"], ["九", "jiǔ", "nine"], ["十", "shí", "ten"],
  ["我", "wǒ", "I, me"], ["你", "nǐ", "you"], ["他", "tā", "he"], ["她", "tā", "she"], ["是", "shì", "to be"], ["不", "bù", "not"],
  ["老师", "lǎoshī", "teacher"], ["学生", "xuésheng", "student"], ["中国人", "Zhōngguó rén", "Chinese person"], ["朋友", "péngyou", "friend"],
  ["爸爸", "bàba", "dad"], ["妈妈", "māma", "mum"], ["哥哥", "gēge", "older brother"], ["姐姐", "jiějie", "older sister"],
  ["弟弟", "dìdi", "younger brother"], ["妹妹", "mèimei", "younger sister"], ["家", "jiā", "home, family"], ["有", "yǒu", "to have"],
  ["吃", "chī", "to eat"], ["喝", "hē", "to drink"], ["水", "shuǐ", "water"], ["茶", "chá", "tea"], ["米饭", "mǐfàn", "rice"],
  ["咖啡", "kāfēi", "coffee"], ["想", "xiǎng", "to want"], ["很", "hěn", "very"], ["好吃", "hǎochī", "tasty"],
  // Banking and finance
  ["钱", "qián", "money"], ["多少", "duōshao", "how much"], ["这个", "zhège", "this"], ["贵", "guì", "expensive"], ["便宜", "piányi", "cheap"],
  ["人民币", "rénmínbì", "renminbi (RMB)"], ["美元", "měiyuán", "US dollar"], ["元", "yuán", "yuan (written)"], ["块", "kuài", "yuan (spoken)"],
  ["零", "líng", "zero"], ["百", "bǎi", "hundred"], ["千", "qiān", "thousand"], ["两", "liǎng", "two (of something)"],
  ["万", "wàn", "ten thousand"], ["亿", "yì", "hundred million"],
  ["银行", "yínháng", "bank"], ["去", "qù", "to go"], ["账户", "zhànghù", "account"], ["卡", "kǎ", "card"], ["密码", "mìmǎ", "PIN, password"],
  ["存钱", "cún qián", "to deposit money"], ["取钱", "qǔ qián", "to withdraw money"], ["转账", "zhuǎnzhàng", "to transfer"], ["手机", "shǒujī", "mobile phone"],
  ["市场", "shìchǎng", "market"], ["股票", "gǔpiào", "stock, share"], ["价格", "jiàgé", "price"], ["涨", "zhǎng", "to rise"], ["跌", "diē", "to fall"],
  ["今天", "jīntiān", "today"], ["了", "le", "(it happened)"], ["投资", "tóuzī", "to invest"], ["利率", "lìlǜ", "interest rate"],
  ["汇率", "huìlǜ", "exchange rate"], ["高", "gāo", "high"], ["低", "dī", "low"],
  ["公司", "gōngsī", "company"], ["客户", "kèhù", "client"], ["会议", "huìyì", "meeting"], ["合同", "hétong", "contract"],
  ["请", "qǐng", "please"], ["风险", "fēngxiǎn", "risk"], ["合规", "héguī", "compliance"], ["审核", "shěnhé", "to review, audit"],
  ["身份证", "shēnfènzhèng", "ID card"],
  ["加密货币", "jiāmì huòbì", "cryptocurrency"], ["比特币", "bǐtèbì", "bitcoin"], ["交易所", "jiāoyìsuǒ", "exchange (trading)"],
  ["钱包", "qiánbāo", "wallet"], ["买", "mǎi", "to buy"], ["卖", "mài", "to sell"], ["手续费", "shǒuxùfèi", "fee"]
];
const S = (zh, en, extra) => ({ zh, en, extra });

const TRACKS = {
  everyday: {
    name: "Everyday Chinese", short: "Everyday", blurb: "Greetings, numbers, people, family and food.",
    units: [
      { id: "e1", title: "Greetings", hz: "你好", color: "#d7261e", lessons: [
        { t: "Hello and goodbye", w: ["你好", "再见", "谢谢", "不客气"], s: [S(["谢谢", "再见"], "Thank you, goodbye", "你好")],
          tip: { title: "Tones change meaning", body: "Mandarin has four tones. mā (high and flat), má (rising), mǎ (dipping), mà (falling). The marks over the vowels show them. Tap the speaker on every card and copy the voice." } },
        { t: "Sorry, and it's okay", w: ["对不起", "没关系", "早上好", "晚安"], s: [] }] },
      { id: "e2", title: "Numbers", hz: "一二三", color: "#c2410c", lessons: [
        { t: "One to five", w: ["一", "二", "三", "四", "五"], s: [] },
        { t: "Six to ten", w: ["六", "七", "八", "九", "十"], s: [] }] },
      { id: "e3", title: "People", hz: "我你他", color: "#0f766e", lessons: [
        { t: "I, you, he, she", w: ["我", "你", "他", "她", "是", "朋友"], s: [S(["我", "是", "你", "朋友"], "I am your friend", "他")],
          tip: { title: "No verb endings", body: "是 shì means am, is and are. It never changes: 我是, 你是, 他是. Chinese verbs have no endings for person or tense." } },
        { t: "Teacher and student", w: ["老师", "学生", "不"], s: [S(["她", "是", "老师"], "She is a teacher", "学生"), S(["我", "不", "是", "老师"], "I am not a teacher", "她")] },
        { t: "Where people are from", w: ["中国人"], s: [S(["他", "不", "是", "中国人"], "He is not Chinese", "我"), S(["你", "是", "学生"], "You are a student", "老师")] }] },
      { id: "e4", title: "Family", hz: "家", color: "#7c3aed", lessons: [
        { t: "Mum and dad", w: ["爸爸", "妈妈", "家", "有"], s: [S(["我", "妈妈", "是", "老师"], "My mum is a teacher", "爸爸")] },
        { t: "Brothers and sisters", w: ["哥哥", "姐姐", "弟弟", "妹妹"], s: [S(["我", "有", "哥哥"], "I have an older brother", "妹妹"), S(["她", "有", "妹妹"], "She has a younger sister", "弟弟")] }] },
      { id: "e5", title: "Food and drink", hz: "吃喝", color: "#b45309", lessons: [
        { t: "Water, tea, coffee", w: ["喝", "水", "茶", "咖啡", "想"], s: [S(["我", "想", "喝", "茶"], "I want to drink tea", "水"), S(["我", "不", "喝", "咖啡"], "I don't drink coffee", "茶")] },
        { t: "Eating", w: ["吃", "米饭", "很", "好吃"], s: [S(["米饭", "很", "好吃"], "The rice is very tasty", "茶"), S(["我", "想", "吃", "米饭"], "I want to eat rice", "喝")] }] }
    ]
  },
  finance: {
    name: "Chinese for Banking and Finance", short: "Finance", blurb: "Money, big numbers, the bank, markets, compliance and crypto.",
    units: [
      { id: "f1", title: "Money", hz: "钱", color: "#b8860b", lessons: [
        { t: "How much is it?", w: ["钱", "多少", "这个", "贵", "便宜", "很"], s: [S(["这个", "多少", "钱"], "How much is this?", "贵"), S(["这个", "很", "贵"], "This is very expensive", "便宜")],
          tip: { title: "Ask a price", body: "这个多少钱 zhège duōshao qián is how much is this. The word order is this, how much, money. A question needs no change in order." } },
        { t: "Currencies", w: ["人民币", "美元", "元", "块", "我", "有"], s: [S(["我", "有", "美元"], "I have US dollars", "人民币"), S(["我", "有", "人民币"], "I have renminbi", "美元")],
          tip: { title: "元 and 块", body: "Prices are written in 元 yuán and said in 块 kuài. ¥50 reads 五十块 in a shop. Both are units of the renminbi (RMB, also written CNY)." } }] },
      { id: "f2", title: "Big numbers", hz: "万亿", color: "#0f766e", lessons: [
        { t: "Hundreds and thousands", w: ["一", "零", "百", "千", "两"], s: [S(["两", "千"], "2,000", "百"), S(["一", "百"], "100", "千")],
          tip: { title: "两 for two of something", body: "Use 两 liǎng, not 二, before a unit: 两千 is 2,000, 两块 is 2 yuan. 二 stays in counting and in the last digit: 十二 is 12." } },
        { t: "Ten thousand and up", w: ["万", "亿"], s: [S(["一", "万", "美元"], "10,000 US dollars", "亿"), S(["两", "亿"], "200 million", "万")],
          tip: { title: "Count in groups of four zeros", body: "English groups by three zeros, Chinese by four. 一万 is 10,000. 十万 is 100,000. 一百万 is 1,000,000. 一亿 is 100,000,000. Read big figures as how many 万 or 亿." } }] },
      { id: "f3", title: "At the bank", hz: "银行", color: "#1d4ed8", lessons: [
        { t: "Accounts and cards", w: ["银行", "去", "账户", "卡", "密码"], s: [S(["我", "去", "银行"], "I am going to the bank", "卡"), S(["我", "有", "账户"], "I have an account", "密码")] },
        { t: "Moving money", w: ["存钱", "取钱", "转账", "手机", "想"], s: [S(["我", "想", "存钱"], "I want to deposit money", "取钱"), S(["我", "想", "转账"], "I want to make a transfer", "手机")],
          tip: { title: "Verb plus money", body: "存钱 is store money, 取钱 is take money. Many money verbs are one action plus 钱. 转账 is turn account, a transfer." } }] },
      { id: "f4", title: "Markets", hz: "股市", color: "#be123c", lessons: [
        { t: "Up and down", w: ["市场", "股票", "价格", "涨", "跌", "今天", "了"], s: [S(["今天", "股票", "涨", "了"], "Stocks rose today", "跌"), S(["价格", "跌", "了"], "The price fell", "涨")],
          tip: { title: "Red means up", body: "In China a rising price is shown in red and a falling one in green, the opposite of most Western screens. 了 le after the verb says the change happened." } },
        { t: "Rates", w: ["投资", "利率", "汇率", "高", "低"], s: [S(["利率", "很", "高"], "The interest rate is very high", "低"), S(["汇率", "很", "低"], "The exchange rate is very low", "高")] }] },
      { id: "f5", title: "Work and compliance", hz: "合规", color: "#4338ca", lessons: [
        { t: "Clients and meetings", w: ["公司", "客户", "会议", "合同"], s: [S(["我", "有", "会议"], "I have a meeting", "合同"), S(["这个", "客户", "有", "合同"], "This client has a contract", "会议")] },
        { t: "Risk and review", w: ["风险", "合规", "审核", "身份证", "请"], s: [S(["请", "审核", "合同"], "Please review the contract", "会议"), S(["这个", "合同", "有", "风险"], "This contract has risks", "合规")],
          tip: { title: "Know your customer", body: "Onboarding a client in China asks for the 身份证 shēnfènzhèng, the national ID card. 审核 shěnhé is the review step, 合规 héguī the compliance team." } }] },
      { id: "f6", title: "Crypto", hz: "币", color: "#7c3aed", lessons: [
        { t: "Coins and wallets", w: ["加密货币", "比特币", "交易所", "钱包"], s: [S(["我", "有", "钱包"], "I have a wallet", "比特币")] },
        { t: "Buy and sell", w: ["买", "卖", "手续费"], s: [S(["我", "想", "买", "比特币"], "I want to buy bitcoin", "卖"), S(["手续费", "很", "高"], "The fee is very high", "低")],
          tip: { title: "买 and 卖", body: "买 mǎi (dipping tone) is buy, 卖 mài (falling tone) is sell. The same syllable with two tones gives opposite meanings, so listen closely." } }] }
    ]
  }
};
self.COURSE = { WORDS, TRACKS };

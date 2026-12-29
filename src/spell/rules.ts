/** Common mistakes that a dictionary misses or explains badly, as they stand at the start of a word or inside it. */
const RULES: [RegExp, string][] = [
  [/됬/, "됐"], [/헸/, "했"], [/되요/, "돼요"], [/뵈요/, "봬요"], [/않되/, "안 되"], [/않돼/, "안 돼"], [/^몇일/, "며칠"], [/([할갈볼줄올될낼살릴릴킬칠길])께(?=요?$)/, "$1게"], [/^금새$/, "금세"], [/왠만/, "웬만"], [/^웬지$/, "왠지"], [/왠일/, "웬일"], [/어떻해/, "어떡해"],
  [/^문안(?=하[다게고여]|한|할)/, "무난"], [/^어의(?=없)/, "어이"], [/희안/, "희한"], [/역활/, "역할"], [/설겆이/, "설거지"], [/오랫만/, "오랜만"], [/갯수/, "개수"], [/(최대|최소|절대|기대|평균|초기|결과|극)값/, "$1값"], [/^구지$/, "굳이"], [/명예회손/, "명예훼손"],
  [/촛점/, "초점"], [/댓가/, "대가"], [/헛점/, "허점"], [/싯가/, "시가"], [/([있없했됐겠])슴/, "$1음"], [/읍니다$/, "습니다"], [/([하주시오])십시요/, "$1십시오"], [/내노라/, "내로라"], [/삼가해/, "삼가"], [/^건내/, "건네"], [/눈쌀/, "눈살"], [/웅큼/, "움큼"], [/폭팔/, "폭발"],
  [/통채/, "통째"], [/귀뜸/, "귀띔"], [/짜집기/, "짜깁기"], [/컨데$/, "컨대"], [/서슴치/, "서슴지"], [/뒤치닥거리/, "뒤치다꺼리"], [/승락/, "승낙"], [/(깨끗|일일|틈틈|곰곰|번번|나날|겹겹|샅샅|따뜻|뚜렷|반듯반듯|느긋|버젓|줄줄|누누|간간)히$/, "$1이"], [/(꼼꼼|솔직|조용|분명|열심|꾸준|철저|정확|신속|충분|급급)이$/, "$1히"],
  [/베게/, "베개"], [/찌게/, "찌개"], [/육계장/, "육개장"], [/떡볶기/, "떡볶이"], [/([가-힣])던지([가-힣]*)$/, "$1든지$2"], [/알맞는/, "알맞은"], [/걸맞는/, "걸맞은"], [/치루([고는다어])/, "치르$1"], [/잠궈/, "잠가"], [/담궈/, "담가"], [/^않(?=하|했|할|한|합|좋|될|된|됩|됐)/, "안 "], [/^안(?=습니다|는다|았다|기로)/, "않"],
  [/몇 ?일(?=간|동안|째)/, "며칠"], [/제작년/, "재작년"], [/어짜피/, "어차피"], [/일부로/, "일부러"], [/들어나(?=[다는고지며면서])/, "드러나"], [/뒤쳐/, "뒤처"], [/넓직/, "널찍"], [/^궂이$/, "굳이"], [/부주금/, "부조금"], [/닥달/, "닦달"], [/재털이/, "재떨이"], [/우뢰/, "우레"], [/휴계실/, "휴게실"], [/계시판/, "게시판"], [/^게제/, "게재"], [/결제(?=를? ?받|서류|판$|라인|권자|선$)/, "결재"], [/^연애인/, "연예인"], [/발자욱/, "발자국"], [/무릎쓰/, "무릅쓰"], [/곱배기/, "곱빼기"],
];
const VALUE = { 최대값: "최댓값", 최소값: "최솟값", 절대값: "절댓값", 기대값: "기댓값", 극값: "극값", 초기값: "초깃값", 결과값: "결괏값", 평균값: "평균값" } as Record<string, string>;

export function ruleFor(word: string): string | null {
  for (const [wrong, right] of RULES) {
    if (!wrong.test(word)) continue;
    const fixed = word.replace(wrong, right).replace(/(최대|최소|절대|기대|초기|결과|극|평균)값/, (all) => VALUE[all] ?? all);
    if (fixed !== word) return fixed;
  }
  return null;
}

// One-syllable parts that official Korean puts behind words, and before them.
const BEHIND = new Set([..."등별용형적화률율법권자부팀실과급력비금료안수량액점명년월일분초개측간내외중상하후도표장서원소청국처관구역증품물기망선로령칙항회층"]);
const BEFORE = new Set([..."대신구본제총각전타현재무비준초반최소약첫매한두세네신"]);
const PARTICLE = /(?:으로서|으로써|에서는|에서의|으로|에서|에게|까지|부터|이나|이며|이고|에는|에도|과의|와의|로서|로써|별로|[을를이가은는의에도로와과만])$/;
/**
 * True for words made of known ones, such as 안전관리체계, which the dictionary only knows apart. Every part
 * needs two syllables, but for one short part at either end: more would let most mistakes through.
 */
export function isCompound(word: string, knows: (word: string) => boolean): boolean {
  const split = (rest: string, depth: number): boolean => {
    if (depth && rest.length > 1 && knows(rest)) return true;
    if (depth > 4) return false;
    for (let size = rest.length - 2; size >= 2; size--) if (knows(rest.slice(0, size)) && split(rest.slice(size), depth + 1)) return true;
    return false;
  };
  const whole = (one: string) => one.length > 1 && (knows(one) || (one.length > 3 && split(one, 0)));
  const ends = (one: string) => whole(one) || (one.length > 2 && BEHIND.has(one[one.length - 1]) && whole(one.slice(0, -1)));
  const bare = word.replace(PARTICLE, "");
  return [word, bare].some((one) => one.length > 2 && (ends(one) || (BEFORE.has(one[0]) && ends(one.slice(1)))));
}

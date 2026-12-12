// Screen prints in a 400-unit square, clipped by the actual outline in plate.js.
// Only the two named prints include landmarks. Other parks share regional motifs.
const desert = new Set(["death-valley", "grand-canyon", "big-bend", "joshua-tree", "canyonlands", "badlands", "capitol-reef", "petrified-forest", "zion", "white-sands", "great-sand-dunes", "saguaro", "guadalupe-mountains", "great-basin", "arches", "mesa-verde", "carlsbad-caverns", "bryce-canyon", "chiricahua"]);
const coast = new Set(["everglades", "kenai-fjords", "isle-royale", "channel-islands", "voyageurs", "biscayne", "dry-tortugas", "acadia", "virgin-islands", "american-samoa", "indiana-dunes", "haleakal", "hawai-i-volcanoes"]);

const bison = `<path d="M9 48Q2 40 8 25L3 19Q10 20 13 23L20 18Q27 4 45 8Q59 9 68 16C77 20 89 16 94 23Q99 27 99 39L102 46L98 49L96 34L92 44L97 59H90L81 44L82 59H75L73 43L57 46L52 60H45L46 48L38 59H30L33 51L29 52L23 44L19 51L16 47L10 49Z"/><path d="M18 27Q30 31 28 16Q35 31 18 31Z" fill="var(--horn,#f9db91)"/>`;
const arch = `<path fill-rule="evenodd" d="M2 60L11 52L13 35L12 27L17 14L25 9L40 7L47 4L64 7L70 14L79 23L82 34L79 43L87 54L100 59V65H0ZM29 59L34 40L32 32Q37 15 48 17Q63 18 65 34L59 45L58 59Z"/>`;
const pine = `<path d="M0 0L-3 13L-1 12L-7 22L-4 21L-10 31L-6 29L-11 38L-8 37L-15 47L-8 44L-16 56L-11 54L-19 64L-3 61L-2 76H2L3 61L17 65L13 58L18 60L9 50L15 52L8 41L12 43L6 32L10 34L5 23L8 25L2 12L4 14Z"/>`;

function grove(id, color, trees) {
  return `<g fill="${color}">${trees.map(([x,y,s]) => `<use href="#${id}" transform="translate(${x} ${y}) scale(${s})"/>`).join("")}</g>`;
}

export function seal(place) {
  const mark = place.id === "yellowstone" ? bison : place.id === "arches" ? arch :
    '<path d="M0 59L36 8L53 29L66 14L104 59ZM24 36L36 29L45 35L35 18ZM56 34L61 33L72 36L66 25Z" fill-rule="evenodd"/>';
  return `<svg viewBox="0 0 100 100" aria-hidden="true" class="seal">
    <circle cx="50" cy="50" r="47" fill="none" stroke="currentColor" stroke-width="2.5"/>
    <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" stroke-dasharray="1.8 2"/>
    <g fill="currentColor" transform="translate(16 ${place.year ? 19 : 27}) scale(.67)">${mark}</g>
    ${place.year ? `<text x="50" y="76" text-anchor="middle" fill="currentColor" font-family="var(--sans)" font-size="13" font-weight="700">${place.year}</text>` : ""}
  </svg>`;
}

const clouds = `<path fill="#fff1c9" d="M0 89L76 87L111 83L132 84L178 89L58 92H0ZM225 110L299 105L310 100L349 99L370 95L400 94V108ZM0 125L93 121L131 126L31 128ZM192 67L255 62L283 63L313 67Z"/>`;
const birds = `<path fill="#1b3f3b" d="M186 105Q196 103 201 109Q205 102 216 101Q206 105 201 114Q196 107 186 105ZM215 92Q221 91 226 94Q230 89 237 90L226 98ZM239 114Q248 113 252 118Q257 112 264 112L252 121Z"/>`;

function highCountry(id, yellowstone) {
  return `<defs><g id="${id}">${pine}</g></defs>
    <rect width="400" height="400" fill="#8cbcb5"/>
    <path fill="#bad2bd" d="M0 72L400 83V206H0Z"/>
    <path fill="#f6d99a" d="M0 108L400 92V211H0Z"/>
    <path fill="#f7b458" d="M0 141L400 122V215H0Z"/>
    <circle fill="#ffedac" cx="121" cy="121" r="55"/>
    ${clouds}${birds}
    <path fill="#749999" d="M0 155L29 146L52 130L66 137L83 130L112 151L151 139L167 147L202 132L245 160L306 126L322 142L374 115L400 135V250H0Z"/>
    <path fill="#416b72" d="M0 176L63 154L91 174L139 142L151 146L174 128L183 131L198 118L209 132L217 130L264 165L294 143L307 145L341 108L359 134L369 132L400 152V244H0Z"/>
    <path fill="#ffedc4" d="M110 162L139 142L151 146L174 128L183 131L198 118L209 132L217 130L250 157L218 141L220 150L196 131L181 158L185 140L175 144L176 135L151 155L136 150ZM295 156L341 108L359 134L370 132L387 145L362 138L356 144L338 119L338 132L325 134L310 154L315 143Z"/>
    <path fill="#254d56" d="M0 140L26 151L42 149L85 176L125 168L165 191L217 183L242 189L273 173L284 173L344 149L400 171V255H0Z"/>
    <path fill="#4b7970" d="M0 209L63 181L106 183L180 211L255 201L308 182L399 167L400 306H0Z"/>
    <path fill="#143f3a" d="M0 185Q69 184 140 222L217 228L319 196L400 181V266H0Z"/>
    ${grove(id, "#143f3a", [[31,141,.9],[54,155,.74],[69,172,.58],[84,152,.97],[96,185,.46],[123,190,.56],[135,202,.4],[175,211,.3],[275,192,.48],[289,182,.56],[311,154,.8],[328,123,1.2],[347,141,.94]])}
    <path fill="#68a7a3" d="M0 231H400V333H0Z"/>
    <path fill="#fae8bb" d="M43 232H306L180 237L216 241L89 244L156 237ZM105 249H255L196 253H131ZM172 261L276 257L287 261ZM45 274L199 271L145 276Z"/>
    ${yellowstone ? `<path fill="#d4e2ce" d="M128 229Q95 224 119 215Q112 201 139 204Q121 189 145 192Q130 179 153 185Q150 165 159 167Q131 141 155 140Q135 118 162 124Q154 107 174 115Q192 102 196 121Q213 127 192 138Q207 151 185 157Q197 175 189 182Q210 173 195 195Q225 180 213 205Q248 196 238 216Q263 216 263 229Z"/>
    <path fill="#fff5d7" d="M109 229Q111 220 141 220Q125 207 157 210Q160 194 171 200Q175 174 164 169Q177 175 177 192Q181 157 161 139Q152 131 169 134Q167 117 187 129Q184 138 180 139Q188 156 183 178L187 177L184 202Q196 192 191 208Q211 198 206 214Q230 207 229 219Q261 220 250 230Z"/>` : ""}
    <path fill="#d69840" d="M0 242L98 258L50 264L132 273L77 286L214 299L400 285V400H0Z"/>
    <path fill="#ebc164" d="M0 292L67 296L124 292L178 294L252 280L222 278L400 249V325L229 318L96 329L0 324Z"/>
    <path fill="#7d772e" d="M0 310L90 305L218 324L400 295V400H0Z"/>
    <path fill="#e4ad49" d="M71 313L283 314L259 320L305 326L139 330L180 325Z"/>
    ${yellowstone ? `<g transform="translate(132 255) scale(1.04)" fill="#392920">${bison}</g>
      <g transform="translate(279 290) scale(-.45 .45)" fill="#533624">${bison}</g>` : ""}
    <path fill="#245545" d="M0 289L102 338L246 350L400 289V400H0Z"/>
    ${grove(id, "#123d35", [[8,110,3.6],[38,168,2.85],[71,230,1.7],[96,259,1.45],[322,242,1.4],[348,174,2.7],[393,111,3.4]])}
    <path fill="#102f2b" d="M0 308L95 345L136 351L117 354L205 371L257 357L248 356L400 308V400H0Z"/>
    ${grove(id, "#102f2b", [[15,203,2.7],[66,252,1.98],[91,306,1.22],[115,325,.67],[282,315,1],[301,288,1.32],[326,248,2],[361,228,2.7]])}`;
}

function sandstone(arches) {
  return `<rect width="400" height="400" fill="#e87841"/>
    <path fill="#f5ac46" d="M0 81L400 59V182H0Z"/>
    <circle cx="192" cy="142" r="62" fill="#ffeb9d"/>${clouds}
    <path fill="#c5552c" d="M0 93H84L92 153L119 167L152 180L203 173L249 176L295 151L312 98L346 83L400 99V400H0Z"/>
    <path fill="#f6a040" d="M0 192L191 209L400 173V311H0Z"/>
    <path fill="#aa3f26" d="M0 161H87L101 223L152 244L250 254L276 234L300 165L400 133V400H0Z"/>
    ${arches ? `<g fill="#822c1b" transform="translate(72 127) scale(2.78 2.26)">${arch}</g>
    <path fill="#f47831" d="M112 247L103 190L120 156L140 146L183 143L204 136L249 143L267 163L208 151L173 166L149 178L137 224L144 248Z"/>` : ""}
    <path fill="#f17c33" d="M0 250L127 264L192 287L284 266L400 227V400H0Z"/>
    <path fill="#843322" d="M0 251L157 301L235 302L400 239V400H0Z"/>
    <path fill="#562823" d="M0 302L162 337L277 303L400 301V400H0Z"/>`;
}

function seashore() {
  return `<rect width="400" height="400" fill="#88bdbf"/>
    <path fill="#f6ca86" d="M0 98L400 160V215H0Z"/>
    <circle cx="134" cy="169" r="51" fill="#fff1b9"/>${clouds}${birds}
    <path fill="#206280" d="M0 196H400V400H0Z"/>
    <path fill="#a1d2c1" d="M0 228L245 211L400 224L318 230L239 225L55 233ZM50 269Q105 238 242 246T400 254V265Q267 230 50 269ZM0 310Q114 271 260 297L400 285V310Q163 286 0 323Z"/>
    <path fill="#fff0ba" d="M75 204H190L132 212L153 219L65 223L119 209ZM62 254L164 230L124 241L189 239Z"/>
    <path fill="#154547" d="M0 178L45 193L83 220L0 215ZM400 128L346 159L320 189L226 215L400 209ZM0 255L67 269L94 314L260 353L400 290V400H0Z"/>`;
}

// An engraved pattern for places without a park illustration. The colors follow
// the two nameplates, including when both selections are the same kind of land.
function engraving(role) {
  const [ground, ink, light] = role === "big"
    ? ["#417563", "#11483f", "#99bc86"]
    : ["#ce6236", "#85321f", "#f4bc66"];
  return `<rect width="400" height="400" fill="${ground}"/>
    <path fill="${ink}" d="M0 300Q70 177 156 215T260 117T400 44V400H0Z"/>
    <g fill="none" stroke="${light}">
      ${Array.from({ length: 30 }, (_, i) =>
        `<path transform="translate(0 ${i * 16 - 230})" stroke-width="${i % 5 ? 1.3 : 3}" d="M0 300Q70 177 156 215T260 117T400 44"/>`
      ).join("")}
    </g>`;
}

const sceneCache = Object.create(null);

export function printScene(place, id, role) {
  if (place.kind !== "national_park" || place.id === "gateway-arch") {
    const key = `e:${role}`;
    return (sceneCache[key] ??= engraving(role));
  }
  if (desert.has(place.id)) {
    const arches = place.id === "arches";
    const key = arches ? "s:1" : "s:0";
    return (sceneCache[key] ??= sandstone(arches));
  }
  if (coast.has(place.id)) return (sceneCache.c ??= seashore());
  const country = highCountry(id, place.id === "yellowstone");
  return role === "small" && place.id !== "yellowstone"
    ? `<g transform="translate(400 0) scale(-1 1)">${country}</g>`
    : country;
}

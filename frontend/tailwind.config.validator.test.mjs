import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ═══════════════════════════════════════════════════════════════════
// UI 回归测试：Sidebar 按钮可见性 & Tailwind 颜色定义兼容性
// ── 触发该测试的真实线上问题 ──
// 浏览器实测：当前运行浏览器不支持 CSS Color Level 4 `rgb(triplet / alpha)` 斜杠语法。
//   t4 样式：rgb(var(--neon-pink) / var(--x, 1))  →  computed: rgba(0, 0, 0, 0) 透明
//   t5 样式：rgba(var(--neon-pink), 0.9)           →  computed: rgba(241,94,140,0.9) ✓
// 结果：Sidebar 刷新按钮 class=bg-neon-pink → 背景透明；又写死 text-white → 日间白字白底 = 看不见。
// ═══════════════════════════════════════════════════════════════════

const tailwindCfgRaw = readFileSync(resolve(__dirname, 'tailwind.config.js'), 'utf8')
// 每个自定义颜色通道：一旦 tailwind.config 的颜色结构出问题，全量样式瘫痪
const COLOR_CHANNELS = [
  'void-950', 'void-900', 'void-800', 'void-700', 'void-600',
  'neon-pink', 'neon-rose', 'neon-cyan', 'neon-violet', 'neon-amber', 'neon-emerald',
  'haze-50', 'haze-100', 'haze-300', 'haze-400', 'haze-500',
]

describe('[UI Regression] Tailwind 颜色定义必须兼容当前浏览器', () => {
  it('禁止使用 "rgb(var(--x) / <alpha-value>)" 斜杠语法（会让 Tailwind 产出带斜杠的样式，浏览器解析为透明）', () => {
    const slashSyntaxRegex = /rgb\(\s*var\(--[^)]+\)\s*\/\s*<alpha-value>\s*\)/g
    const offendingLines = []
    tailwindCfgRaw.split('\n').forEach((line, idx) => {
      const m = line.match(slashSyntaxRegex)
      if (m) offendingLines.push(`L${idx + 1}: ${m.join(' ')}`)
    })
    expect(
      offendingLines,
      `发现 ${offendingLines.length} 处浏览器不支持的 Color-Level-4 斜杠语法`
      + '（Tailwind 产出 rgb(var(--x) / 1) 后被解析为透明，全量 UI 瘫痪）。'
      + '请改为逗号分隔的 rgba(var(--x), var(--tw-*-opacity, 1)) 或等效写法。\n'
      + offendingLines.join('\n'),
    ).toHaveLength(0)
  })

  it('每个颜色通道在 tailwind.config 中必须存在绑定（防止误删后全站隐形）', () => {
    COLOR_CHANNELS.forEach((ch) => {
      // 三种匹配方式：
      // 1) tailwind 配置中直接出现 CSS var(--${ch}) 引用（无论 key 怎么命名，我们都认）
      // 2) 对象 key 被引号包围 'xxx' 或 "xxx"（neon 组粉色= pink 不带 neon- 前缀，也能命中）
      // 3) 对象 key 为数字字面量（void / haze 组的 50/100/300/.../950）
      const cssVarRef = `var(--${ch})`
      const stripped = ch.replace(/^(void|neon|haze)-/, '')
      const quotedKey =
        tailwindCfgRaw.includes(`'${ch}'`) || tailwindCfgRaw.includes(`"${ch}"`) ||
        tailwindCfgRaw.includes(`'${stripped}'`) || tailwindCfgRaw.includes(`"${stripped}"`)
      const numericKey = /^\d+$/.test(stripped) && tailwindCfgRaw.includes(`${stripped}:`)
      const bound =
        tailwindCfgRaw.includes(cssVarRef) || quotedKey || numericKey
      expect(
        bound,
        `颜色通道 ${ch} 在 tailwind.config.js 中没有绑定引用（既无 var(--${ch}) 也无 key）。`
        + '对应 bg-* text-* utility 会被 Tailwind 忽略 → 相关样式全站透明。',
      ).toBe(true)
    })
  })

  it('颜色声明必须用 rgba()（逗号旧语法），不能再使用无 alpha 的 rgb(...) 默认值', () => {
    const plainRgbRegex = /:\s*'rgb\([^)]+'\s*,?/g
    const perLine = []
    tailwindCfgRaw.split('\n').forEach((line, idx) => {
      const m = line.match(plainRgbRegex)
      if (m) perLine.push(`L${idx + 1}: ${m.join(' ')}`)
    })
    expect(
      perLine,
      `检测到 ${perLine.length} 处用 "rgb(...)" 写死颜色默认值。请使用 rgba 逗号形式`
      + ' （配合 Tailwind <alpha-value> 替换后也仍走逗号，保证浏览器兼容）。\n'
      + perLine.join('\n'),
    ).toHaveLength(0)
  })
})

// Sidebar behavior and access controls are exercised in src/components/Sidebar.test.jsx.

describe('[UI Regression] 全局 CSS 颜色兼容性：禁止 index.css 再出现 Color-Level-4 斜杠语法', () => {
  let indexCss
  beforeAll(() => {
    const cssCandidates = [resolve(__dirname, 'src/index.css'), resolve(__dirname, 'index.css')]
    indexCss = cssCandidates.reduce((acc, p) => {
      if (acc) return acc
      try { return readFileSync(p, 'utf8') } catch (_) { return null }
    }, null)
    expect(indexCss, '找不到 index.css').not.toBe(null)
  })

  it('index.css 全文件禁止任何 `rgb(...)` 带斜杠 / 透明度的写法（浏览器解析为 rgba(0,0,0,0) 透明，chip 背景实测证实过）', () => {
    // 兼容两种斜杠形态：rgb(var(--x) / 0.12)  与  rgb(255 255 255 / 0.06)
    const slashRegex = /rgb\(\s*(?:var\(--[^)]+\)|(?:\d+\s+){2,3}\d+)\s*\/\s*[\d.]+[^)]*\)/g
    const matches = [...indexCss.matchAll(slashRegex)].map((m, i) => {
      const lineNo = (indexCss.slice(0, m.index).match(/\n/g) || []).length + 1
      return `L${lineNo}: ${m[0]}`
    })
    expect(
      matches.length,
      `index.css 里发现 ${matches.length} 处不兼容的 rgb(... / alpha) 斜杠语法。\n`
      + '当前运行浏览器不支持 Color Level 4 斜杠语法，全部会被解析为 rgba(0,0,0,0) 透明 → 对应元素底色/边框全消失。\n'
      + '请替换为 rgba(...) 逗号旧语法：rgba(var(--x), alpha) 或 rgba(r,g,b,a)。\n'
      + matches.map(s => '  ' + s).join('\n'),
    ).toBe(0)
  })
})

describe('[UI Regression] 鬼畜区排行榜 序号徽章', () => {
  let indexCss, videoCardSrc
  beforeAll(() => {
    // 文件位置优先项目标准目录：src/index.css 与 src/components/VideoCard.jsx
    const cssCandidates = [
      resolve(__dirname, 'src/index.css'),
      resolve(__dirname, 'index.css'),
    ]
    const vcCandidates = [
      resolve(__dirname, 'src/components/VideoCard.jsx'),
      resolve(__dirname, 'VideoCard.jsx'),
    ]
    indexCss = cssCandidates.reduce((acc, p) => {
      if (acc) return acc
      try { return readFileSync(p, 'utf8') } catch (_) { return null }
    }, null)
    videoCardSrc = vcCandidates.reduce((acc, p) => {
      if (acc) return acc
      try { return readFileSync(p, 'utf8') } catch (_) { return null }
    }, null)
    expect(indexCss, '找不到 index.css 用于校验 kb-rank 样式定义').not.toBe(null)
    expect(videoCardSrc, '找不到 VideoCard.jsx（排行榜卡片渲染组件）').not.toBe(null)
  })

  it('kb-rank--1/2/3/n 在 index.css 里必须使用 rgba(var(), alpha) 逗号旧语法，不得出现斜杠', () => {
    // 抓取 .kb-rank 块从 .kb-rank { 开始到下一个注释段或下一个顶级选择器前
    const blockStart = indexCss.indexOf('.kb-rank')
    const blockEnd   = indexCss.indexOf('/* ═══ 按钮 ═══ */')
    expect(blockStart, '找不到 .kb-rank 样式定义').toBeGreaterThan(-1)
    expect(blockEnd,   '找不到 .kb-rank 之后的下一段边界').toBeGreaterThan(blockStart)
    const rankBlock = indexCss.slice(blockStart, blockEnd)

    const slashRegex = /rgb\(\s*var\(--[^)]+\)\s*\/\s*[\d.]+[^)]*\)/g
    const bad = [...rankBlock.matchAll(slashRegex)].map((m) => m[0])
    expect(
      bad.length,
      `kb-rank 块里发现 ${bad.length} 处 rgb(var(--x) / alpha) 斜杠语法（浏览器解析为透明）：\n`
      + bad.map((s, i) => `  [${i + 1}] ${s}`).join('\n')
      + '\n请改为 rgba(var(--x), alpha) 逗号旧语法（与 tailwind.config 统一兼容性策略）。',
    ).toBe(0)
  })

  it('kb-rank--n（4-6+）日间模式不能用「灰字 + 近灰底」，文字色必须明显深于底色（通道字色非 haze-400）', () => {
    // 日间路径：html:not(.dark) .kb-rank--n  或  .kb-rank--n 内 color: var(--haze-400) 即为隐患
    const nRuleStart = indexCss.indexOf('.kb-rank--n')
    expect(nRuleStart, '找不到 .kb-rank--n 规则').toBeGreaterThan(-1)
    // 从 .kb-rank--n 规则开始，取到下一个 html.dark 规则或末尾
    const nextBoundary = Math.min(
      indexCss.indexOf('html.dark', nRuleStart) === -1 ? Infinity : indexCss.indexOf('html.dark', nRuleStart),
      indexCss.indexOf('\n\n\n', nRuleStart) === -1 ? Infinity : indexCss.indexOf('\n\n\n', nRuleStart),
      indexCss.length,
    )
    const nBlock = indexCss.slice(nRuleStart, nextBoundary)
    const lightOverride = indexCss.indexOf('html:not(.dark) .kb-rank--n')
    const hasLightFgOverride = lightOverride !== -1
    const baseUsesHaze400 = nBlock.includes('--haze-400')  // 基础规则用 haze-400 灰色
    // 只要基础规则用 haze-400 灰色但没有日间深色覆盖，就是用户说的「灰字灰底」
    expect(
      !(baseUsesHaze400 && !hasLightFgOverride),
      'kb-rank--n 基础规则使用 haze-400（灰色字），且未提供 html:not(.dark) 下的深色覆盖。\n'
      + '日间会出现「灰字叠近灰底」，用户肉眼几乎读不清排名数字。\n'
      + '请在日间显式覆盖 color: var(--haze-50) 或等效深色，并提供浅米色淡底。\n'
      + `.kb-rank--n 规则片段：\n${nBlock}`,
    ).toBe(true)
  })

  it('日间 kb-rank--n 背景必须使用 void 系列变量（浅底组），绝不能用 haze 系列（文字色组）—— 否则日间会变深褐底', () => {
    // 变量语义约定（index.css :root 已写明）：
    //   void-950/900/800/700/600 = 背景色组（日间 = 250~212 暖色；夜间 = 深暗色）
    //   haze-50/100/300/400/500  = 文字色组（日间 = 深；夜间 = 浅）
    // 因此「徽章浅底」只能用 void，不能拿 haze 当底（上一版 bug 就是误用了 haze-100=43,40,34 深字色 → 深褐底）
    const lightOverride = indexCss.indexOf('html:not(.dark) .kb-rank--n')
    expect(lightOverride, '必须提供 html:not(.dark) .kb-rank--n 日间覆盖规则').toBeGreaterThan(-1)
    const blockStart = lightOverride
    const blockEnd   = indexCss.indexOf('}', blockStart) + 1
    const lightBlock = indexCss.slice(blockStart, blockEnd)
    // 背景规则必须引用 void（背景色组），不能出现 haze（文字色组）
    const bgRuleMatch = lightBlock.match(/background:\s*([^;]+);/)
    expect(bgRuleMatch, '日间 kb-rank--n 覆盖规则缺少 background').not.toBe(null)
    const bgDecl = bgRuleMatch[1]
    expect(
      bgDecl.includes('var(--void-') && !bgDecl.includes('var(--haze-'),
      `日间 kb-rank--n background=${bgDecl} 使用了错误的颜色变量组。\n`
      + '本项目变量语义：void = 背景色组（日间暖灰浅底）；haze = 文字色组（日间是深字色，不能拿来当底）。\n'
      + '请改为 background: rgba(var(--void-800), 0.92) 或等效的 void 系列变量，避免再次出现「深褐底」Bug。',
    ).toBe(true)
    // 字色规则必须使用 haze-50（最深文字）或其它明显深色，不能用 void
    const fgRuleMatch = lightBlock.match(/color:\s*([^;]+);/)
    expect(fgRuleMatch, '日间 kb-rank--n 覆盖规则缺少 color').not.toBe(null)
    const fgDecl = fgRuleMatch[1]
    expect(
      fgDecl.includes('var(--haze-50)') || fgDecl.includes('var(--haze-100)'),
      `日间 kb-rank--n color=${fgDecl} 未使用深字色通道 haze-50/haze-100，会读不清。`,
    ).toBe(true)
  })

  it('排行榜卡片内：序号徽章必须与标题首行对齐，徽章容器不得用 mt-* 下压导致错位', () => {
    const kbRankIdx = videoCardSrc.indexOf('kb-rank mt-0.5')
    // 修复后序号 <span> 应该只用基础 kb-rank 类（或少量 pad/align），不依赖 mt-0.5 手动下压
    // 我们用「父容器 items-start 对齐 + 徽章无 mt 」来保证标题 clamp-2 换行时始终首行对齐
    const fixedPattern = videoCardSrc.match(/kb-rank[^'"]*(?<!mt-\d+(?:\.\d+)?)/)
    // 简化检查：不允许再出现 "kb-rank mt-" 这种用手动 margin 强制居中的临时方案
    expect(
      kbRankIdx,
      '检测到 VideoCard.jsx 使用 "kb-rank mt-0.5" 强制下压序号徽章 → 与标题首行不对齐。\n'
      + '请移除 mt-0.5，改为让序号徽章自然跟随父容器 items-start，从而与标题 <h4> 的首行基线对齐。\n'
      + '当前片段：' + videoCardSrc.slice(Math.max(0, videoCardSrc.indexOf('kb-rank') - 40), videoCardSrc.indexOf('kb-rank') + 220),
    ).toBe(-1)
  })

  it('1~6 序号徽章尺寸必须统一（kb-rank 基础类 width/height 一致），不得出现 123 透明/456 有色的尺寸差异', () => {
    const baseStart = indexCss.indexOf('.kb-rank {')
    expect(baseStart, '找不到 .kb-rank 基础类').toBeGreaterThan(-1)
    const baseEnd = indexCss.indexOf('}', baseStart) + 1
    const baseDef = indexCss.slice(baseStart, baseEnd)
    expect(baseDef.includes('width:'),  'kb-rank 基础类必须提供统一 width').toBe(true)
    expect(baseDef.includes('height:'), 'kb-rank 基础类必须提供统一 height').toBe(true)
    expect(baseDef.includes('border-radius:'), 'kb-rank 基础类必须提供统一 border-radius').toBe(true)
    expect(baseDef.includes('inline-flex') || baseDef.includes('display:'), 'kb-rank 基础类必须是 inline-flex 以便居中对齐').toBe(true)
    // 所有 --n / --1 / --2 / --3 变体不得再定义 width/height（防止各自为政导致尺寸不一致）
    ;['.kb-rank--1', '.kb-rank--2', '.kb-rank--3', '.kb-rank--n'].forEach((sel) => {
      const s = indexCss.indexOf(sel)
      expect(s, `找不到变体规则 ${sel}`).toBeGreaterThan(-1)
      const e = indexCss.indexOf('}', s)
      const block = indexCss.slice(s, e)
      expect(
        block.includes('width:') || block.includes('height:'),
        `变体规则 ${sel} 不应再定义 width/height，否则与基础类尺寸不一致、出现"123 无底色 456 有"的分裂观感。\n当前内容：\n${block}`,
      ).toBe(false)
    })
  })
  it('前三名共享品牌粉，所有排名标签无描边和光晕', () => {
    const ranks = indexCss.slice(indexCss.indexOf('.kb-rank {'), indexCss.indexOf('/* ═══ 按钮 ═══ */'))
    const top = ranks.match(/\.kb-rank--1,\s*\.kb-rank--2,\s*\.kb-rank--3\s*\{([^}]+)\}/)?.[1]
    expect(top).toContain('var(--bili-pink)')
    expect(top).toContain('var(--rank-top-text)')
    expect(ranks).not.toMatch(/(?:border(?:-color|-width)?|box-shadow|outline):\s*(?!\s*0;|\s*none;)\S/)
    expect(ranks).not.toContain('--neon-amber')
  })
})

// ═══════════════════════════════════════════════════════════════════
// 卡片背景统一（真实用户反馈：「卡片背景颜色不一样，改成一样的白色，灰色比较脏」）
// ── 用户原话现象 ──
//   1) 鬼畜区排行榜 article.kb-card 日间是暖灰色（脏色 ~rgba(243,241,237,0.72)）
//   2) 正在爆发 BurstingVideos section 写死 bg-white = 纯白
//   3) 两张主卡片并排放时，一眼能看出底色不一致
// ── 根因 ──
//   .kb-card 基础类错误地用 void-800（次级面板级暖灰）当卡片容器底；
//   BurstingVideos 使用 Tailwind 默认 slate 色系写死，完全未接入 kb-card 语义层。
// ── 修复策略 ──
//   ① 日间 .kb-card：background = rgba(var(--void-900), 1) = rgb(255,255,255) 纯白
//   ② 夜间 .kb-card：统一走 rgba(var(--void-800), x) 语义变量，不写死 17,17,30
//   ③ BurstingVideos：section 级 className 改用 kb-card 语义类，
//      内部行 hover/排名徽章/文字颜色/遮罩渐隐全部走 CSS 变量或 theme-aware Tailwind 类，
//      绝对禁止出现 bg-white / border-slate / text-slate / bg-red-100 等默认色板写死。
// ═══════════════════════════════════════════════════════════════════
describe('[UI Regression] 卡片背景统一：日间必须纯白，且所有主卡片必须走 kb-card 语义层', () => {
  let indexCss, burstingSrc
  beforeAll(() => {
    const cssCandidates = [resolve(__dirname, 'src/index.css'), resolve(__dirname, 'index.css')]
    const bvCandidates  = [resolve(__dirname, 'src/components/BurstingVideos.jsx'), resolve(__dirname, 'BurstingVideos.jsx')]
    indexCss = cssCandidates.reduce((acc, p) => {
      if (acc) return acc
      try { return readFileSync(p, 'utf8') } catch (_) { return null }
    }, null)
    burstingSrc = bvCandidates.reduce((acc, p) => {
      if (acc) return acc
      try { return readFileSync(p, 'utf8') } catch (_) { return null }
    }, null)
    expect(indexCss,    '找不到 index.css（校验 .kb-card 颜色定义）').not.toBe(null)
    expect(burstingSrc, '找不到 BurstingVideos.jsx（校验正在爆发卡片样式接入）').not.toBe(null)
  })

  describe('.kb-card 基础类：日间纯白 & 夜间走 CSS 变量', () => {
    let cardRule, darkOverride
    beforeAll(() => {
      const baseStart = indexCss.indexOf('.kb-card {')
      expect(baseStart, '找不到 .kb-card { 基础规则').toBeGreaterThan(-1)
      // 基础规则块：取到下一条 top-level 规则前
      const nextSibling = Math.min(
        indexCss.indexOf('html.dark .kb-card', baseStart) === -1 ? Infinity : indexCss.indexOf('html.dark .kb-card', baseStart),
        indexCss.indexOf('.kb-card::before',   baseStart) === -1 ? Infinity : indexCss.indexOf('.kb-card::before',   baseStart),
        indexCss.length,
      )
      cardRule = indexCss.slice(baseStart, nextSibling)

      const darkStart = indexCss.indexOf('html.dark .kb-card')
      if (darkStart !== -1) {
        const darkEnd = indexCss.indexOf('}', darkStart) + 1
        darkOverride = indexCss.slice(darkStart, darkEnd)
      } else {
        darkOverride = ''
      }
    })

    it('日间 .kb-card 背景必须用 void-900（255,255,255 纯白），不能再用 void-800（暖灰脏色）', () => {
      const bgMatch = cardRule.match(/background:\s*([^;]+);/)
      expect(bgMatch, '.kb-card 基础规则缺少 background 声明').not.toBe(null)
      const bgDecl = bgMatch[1].trim()
      expect(
        bgDecl.includes('var(--void-900)'),
        `.kb-card background=${bgDecl} 未使用 void-900（纯白通道）。\n`
        + '用户明确反馈「灰色比较脏」—— 当前 void-800 = (243,241,237) 暖灰会让卡片和 page 背景区分度差、观感脏。\n'
        + '请改为：background: rgba(var(--void-900), 1) 或等效写法，确保日间卡片 = 绝对纯白 rgb(255,255,255)。',
      ).toBe(true)
      expect(
        !bgDecl.includes('var(--void-800)'),
        `.kb-card background=${bgDecl} 使用 void-800（暖灰脏色）当卡片容器底。\n`
        + '变量语义：void-900 = 卡片容器（纯白）；void-800 = 卡片内部次级面板/条轨/分隔行底。\n'
        + '请把 void-800 下移到内部元素使用，卡片级一律走 void-900。',
      ).toBe(true)
    })

    it('夜间 .kb-card 必须走 CSS 变量（void-800），不能写死 rgb(17,17,30) —— 避免 index.css:root 改值时这里忘同步', () => {
      expect(darkOverride, '缺少 html.dark .kb-card 夜间覆盖规则').not.toBe('')
      const bgMatch = darkOverride.match(/background:\s*([^;]+);/)
      expect(bgMatch, 'html.dark .kb-card 缺少 background 声明').not.toBe(null)
      const bgDecl = bgMatch[1].trim()
      expect(
        bgDecl.includes('var(--void-'),
        `夜间 .kb-card background=${bgDecl} 写死色值。请改用 rgba(var(--void-800), <alpha>) CSS 变量，\n`
        + '与 :root / html.dark 变量语义保持一致，避免主题系统扩展时出现硬编码孤岛。',
      ).toBe(true)
    })
  })

  describe('BurstingVideos（正在爆发卡片）：必须接入 kb-card 语义层，禁止 slate 写死', () => {
    it('标题下方的内容卡片必须使用 kb-card 语义类，禁止单独写死 bg-white + border-slate + shadow-sm', () => {
      const sectionRegex = /<div className="([^"]+)"><div className="inner">/g
      const sectionClasses = [...burstingSrc.matchAll(sectionRegex)].map((m) => m[1])
      expect(sectionClasses.length >= 2, `BurstingVideos 应至少有 2 个 section（加载/正常），当前=${sectionClasses.length}`).toBe(true)

      sectionClasses.forEach((cls, i) => {
        expect(
          cls.includes('kb-card'),
          `BurstingVideos section[${i + 1}] className 未包含 "kb-card" 语义类。\n`
          + `当前 class=${cls}\n`
          + '请改用 kb-card + p-5（或需要的 padding），不要写死 bg-white/border-slate/shadow-sm 这套 Tailwind 默认色板。',
        ).toBe(true)
        const forbidden = ['bg-white', 'border-slate', 'shadow-sm']
        const hit = forbidden.filter((t) => cls.includes(t))
        expect(
          hit.length,
          `BurstingVideos section[${i + 1}] class 使用了默认色板：${hit.join('、')}。\n`
          + `当前 class=${cls}\n`
          + '这些类绕过了双主题 CSS 变量系统：日间 bg-white=纯白 会和 kb-card（原 void-800 暖灰）出现分裂底色，\n'
          + '夜间它们仍会产出白背景/浅边，和暗夜霓虹主题完全冲突。\n'
          + '请删除所有写死 bg-white / border-slate-* / shadow-sm，并替换为 kb-card 语义类 + CSS 变量。',
        ).toBe(0)
      })
    })

    it('BurstingVideos 内部：行级 hover / 排名徽章 / 文字颜色 / 渐隐遮罩必须走主题感知变量，不能写死 slate/red/white 默认色', () => {
      // 先剔除注释和字符串模板字面量里的「提示文字」（只看 JSX className/style 实际出现的默认色板 Token）
      // ① 剥去 JS 单行 // 注释（整行）与 /* */ 多行注释
      let cleaned = burstingSrc
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n').map((ln) => {
          const idx = ln.indexOf('//')
          // 字符串里的 // 不剥（简单启发：如果 // 出现在单引号双引号之内则保留）—— 用保守策略：
          // 只剥去行首是缩进 + // 的典型注释行，避免误伤代码中的 "//" URL 或 regex 内部
          if (/^\s*\/\//.test(ln)) return ''
          return ln
        }).join('\n')

      // ② 危险默认色板 Token 正则：必须出现在 className/style 的白色边界；
      //    特别排除 Tailwind 任意值 `[...]` 中被正确引用的 `var(--xxx)`（我们的实现是正确的 CSS 变量），
      //    只要它不是字面量 bg-slate-800 / text-red-500 / bg-white 这种老色板即可。
      const dangerRegex = /(^|[\s"'`,{:])(bg-white|bg-slate-\d+|bg-red-\d+|border-slate-\d+|text-slate-\d+|text-red-\d+|from-white|via-white|to-white)(?=[\s"'`,;)\]}]|$)/g
      const badTokens = [...cleaned.matchAll(dangerRegex)]
        .filter((m) => {
          // 命中了 "替换指南" 注释中的示例类名？已在上面剔除整行注释逻辑中处理；
          // 再兜底：如果命中位置前紧邻字符串 '请改用' / '→' / '禁止' 也忽略
          const ctx = cleaned.slice(Math.max(0, m.index - 120), m.index + 80)
          if (/替换指南|→ 改成|→ 删除|请改用|禁止出现|默认色板/.test(ctx)) return false
          return true
        })
        .map((m) => {
          const lineNo = (burstingSrc.slice(0, m.index).match(/\n/g) || []).length + 1
          return `L${lineNo}: ${m[2]}`
        })

      expect(
        badTokens.length,
        `BurstingVideos.jsx 发现 ${badTokens.length} 处绕过主题系统的默认色板：\n`
        + badTokens.map((x) => '  ' + x).join('\n')
        + '\n\n请改走 void-* / haze-* / neon-* CSS 变量语义类。参考：\n'
        + '  hover:bg-slate-50   → hover:bg-[rgba(var(--void-800),0.8)]\n'
        + '  bg-slate-100        → bg-[rgba(var(--void-700),1)]\n'
        + '  text-slate-800/500/400 → text-haze-50 / text-haze-300 / text-haze-400\n'
        + '  border border-slate-100 → 删除（kb-card::before 自带渐变描边）\n'
        + '  bg-red-100 text-red-600 → kb-chip / kb-burst-pill 语义类\n'
        + '  底部渐隐 from-white via-white/60 → from-void-900 via-[rgba(var(--void-900),0.6)]\n',
      ).toBe(0)
    })
  })
})

describe('正在爆发的排名与增速配色', () => {
  const css = readFileSync(resolve(__dirname, 'src/index.css'), 'utf8')
  it('常规增速用蓝色，爆发状态单独切换到粉色', () => {
    expect(css).toContain('[data-col="speed"], .kb-burst-row:hover .kb-burst-title { color: var(--burst-blue)')
    expect(css).toContain('[data-bursting="true"] [data-col="speed"] { color: var(--rank-top-text)')
    expect(css).toContain('[data-bursting="true"] [data-col="spark"] { color: rgb(var(--bili-pink))')
    expect(css).not.toContain('kb-burst-pill')
  })
  it('空间不足时先隐藏趋势列，窄屏把两项数字上下排列', () => {
    expect(css).toContain('.kb-burst-grid [data-col="spark"] { display: none; }')
    expect(css).toContain('.kb-burst-unit { display: inline; }')
  })
})

// ═══════════════════════════════════════════════════════════════════
// 主题回滚：还原原「暗夜霓虹」配色（用户反馈 B 站蓝过于单一「把所有东西都改成蓝色」= 拒绝）
//   原方案：neon-pink 粉紫主色 (241,94,140) / neon-rose 玫红 (220,38,73) /
//          neon-amber 琥珀金 / neon-violet 紫 / neon-cyan 青 / neon-emerald 翡翠绿
//   void-* 背景：日间暖黄灰 R>G>B (243,241,237)，非 B 站蓝冷蓝灰
//   硬编码的阴影/光晕：还原为粉/紫金 RGB，不再 B 站蓝冷通道
// ═══════════════════════════════════════════════════════════════════
describe('[Theme Rollback] 还原暗夜霓虹（拒绝全蓝）', () => {
  let indexCss
  function extractBlock(src, blockStartMarker) {
    const s = src.indexOf(blockStartMarker)
    if (s === -1) return null
    const open = src.indexOf('{', s)
    if (open === -1) return null
    let depth = 0
    for (let i = open; i < src.length; i++) {
      const c = src[i]
      if (c === '{') depth++
      else if (c === '}') { depth--; if (depth === 0) return src.slice(s, i + 1) }
    }
    return null
  }
  function parseVar(block, name) {
    const re = new RegExp(`--${name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\s*:\\s*(-?\\d+)\\s*,\\s*(-?\\d+)\\s*,\\s*(-?\\d+)\\s*;`)
    const m = block.match(re)
    if (!m) return null
    return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)]
  }
  function warmth(rgb) { return rgb[0] - rgb[2] }

  beforeAll(() => {
    const candidates = [resolve(__dirname, 'src/index.css'), resolve(__dirname, 'index.css')]
    indexCss = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(indexCss, '找不到 index.css').not.toBe(null)
  })

  describe('日间 :root — 必须回到「粉紫金 + 暖黄灰」，不允许 B 站品牌蓝 rgb(0,174,236) 当主色', () => {
    let dayBlock, dayVars = {}
    beforeAll(() => {
      dayBlock = extractBlock(indexCss, ':root {')
      expect(dayBlock, '找不到 :root 日间块').not.toBe(null)
      ;['neon-pink','neon-rose','neon-amber','neon-cyan','neon-violet','neon-emerald',
        'void-950','void-900','void-800','void-700','void-600'].forEach(n => {
          dayVars[n] = parseVar(dayBlock, n)
          expect(dayVars[n], `日间缺少变量 --${n}`).not.toBe(null)
        })
    })

    it('neon-pink 日间必须 = 原霓虹粉 rgb(241,94,140) ±6（B 站品牌蓝 rgb(0,174,236) 绝对禁止）', () => {
      const [r,g,b] = dayVars['neon-pink']
      const isPink = (Math.abs(r - 241) <= 6 && Math.abs(g - 94) <= 6 && Math.abs(b - 140) <= 6)
      const isBiliBlue = (Math.abs(r - 0) <= 3 && Math.abs(g - 174) <= 3 && Math.abs(b - 236) <= 3)
      expect(
        isPink && !isBiliBlue,
        `日间 --neon-pink = rgb(${r},${g},${b})。\n`
        + `用户明确：「不是把所有东西都改成蓝色」→ 必须回滚到原粉 241,94,140，禁止 B 站品牌蓝 rgb(0,174,236)。`,
      ).toBe(true)
    })

    it('6 个 neon 中 至少 3 个必须是明显暖色（R-B ≥ 80），原「粉+玫+金+紫」必须保留，不得全冷蓝', () => {
      const names = ['neon-pink','neon-rose','neon-amber','neon-cyan','neon-violet','neon-emerald']
      const warmCount = names.filter(n => warmth(dayVars[n]) >= 80).length
      expect(
        warmCount >= 3,
        `日间 6 个 neon 中暖色数量 = ${warmCount}（≥3 要求）：\n`
        + names.map(n => `  ${n}=rgb(${dayVars[n].join(',')}) warmth=${warmth(dayVars[n])}`).join('\n')
        + `\n\nB 站蓝改色后所有 neon 都是冷蓝（warmth 全部 ≤ 0），违背用户「不要把所有东西都改成蓝色」。`,
      ).toBe(true)
    })

    it('neon-amber 日间必须 = 琥珀金色（R 最大 G 中间 B 最小，典型金 warmth≥80），不能再是冷蓝阶梯', () => {
      const [r,g,b] = dayVars['neon-amber']
      const isGold = (r > g && g > b && warmth([r,g,b]) >= 80)
      expect(
        isGold,
        `日间 --neon-amber = rgb(${r},${g},${b}) warmth=${warmth([r,g,b])}。\n`
        + `原 amber 是暖金（R>G>B），B 站蓝改色把它变成冷蓝调 #4F99D0 → 用户拒绝，必须回滚。`,
      ).toBe(true)
    })

    it('void-800（次级面板底）/ void-700（条轨/hover底）日间必须是暖黄灰 R>G>B（warmth ∈ [2,10]，典型 243,241,237 warmth=6）', () => {
      const w8 = warmth(dayVars['void-800'])
      const w7 = warmth(dayVars['void-700'])
      const [r8,g8,b8] = dayVars['void-800']
      const warmGray800 = (r8 > g8 && g8 > b8 && w8 >= 2 && w8 <= 10)
      expect(
        warmGray800 && w7 >= 0,
        `日间 void 背景仍是冷蓝灰：\n`
        + `  void-800 = rgb(${dayVars['void-800'].join(',')}) warmth=${w8}（要求 R>G>B 暖黄灰 warmth=2..10）\n`
        + `  void-700 = rgb(${dayVars['void-700'].join(',')}) warmth=${w7}（要求 warmth≥0）\n`
        + `B 站蓝改色后 warmth 都是负值 → 全蓝背景，用户明确拒绝。`,
      ).toBe(true)
    })
  })

  describe('夜间 html.dark — 还原暗夜霓虹（粉+紫+青），不允许 B 站亮夜蓝 22,188,255 当主色', () => {
    let nightBlock, nightVars = {}
    beforeAll(() => {
      nightBlock = extractBlock(indexCss, 'html.dark {')
      expect(nightBlock, '找不到 html.dark 夜间块').not.toBe(null)
      ;['neon-pink','neon-rose','neon-amber','neon-cyan','neon-violet','neon-emerald'].forEach(n => {
        nightVars[n] = parseVar(nightBlock, n)
        expect(nightVars[n], `夜间缺少变量 --${n}`).not.toBe(null)
      })
    })

    it('夜间 neon-pink 必须 = 亮粉 rgb(251,114,153) ±8，禁止 B 站亮夜蓝 rgb(22,188,255)', () => {
      const [r,g,b] = nightVars['neon-pink']
      const isPink = (Math.abs(r - 251) <= 8 && Math.abs(g - 114) <= 8 && Math.abs(b - 153) <= 8)
      const isBiliBlue = (Math.abs(r - 22) <= 6 && Math.abs(g - 188) <= 6 && Math.abs(b - 255) <= 6)
      expect(
        isPink && !isBiliBlue,
        `夜间 --neon-pink = rgb(${r},${g},${b})。\n`
        + `用户明确拒绝「把所有东西都改成蓝色」→ 必须回滚到暗夜霓虹亮粉 251,114,153，禁止 22,188,255 B 站亮蓝。`,
      ).toBe(true)
    })

    it('夜间 6 个 neon 中 至少 3 个必须是明显暖色（R-B ≥ 80），不得全冷蓝', () => {
      const names = ['neon-pink','neon-rose','neon-amber','neon-cyan','neon-violet','neon-emerald']
      const warmCount = names.filter(n => warmth(nightVars[n]) >= 80).length
      expect(
        warmCount >= 3,
        `夜间 6 个 neon 中暖色数量 = ${warmCount}（要求 ≥3）：\n`
        + names.map(n => `  ${n}=rgb(${nightVars[n].join(',')}) warmth=${warmth(nightVars[n])}`).join('\n')
        + `\n\nB 站蓝改色后夜间所有 neon 都是冷蓝 → 必须回滚粉/玫/金紫 至少 3 暖。`,
      ).toBe(true)
    })
  })

  describe('硬编码 rgba — 还原粉/紫/金 硬编码，不允许 B 站蓝一统所有阴影/光晕', () => {
    it('日间 :root 阴影/光晕 必须至少出现 2 处 旧暖色硬编码（粉 241,94,140 / 玫 220,38,73 家族）', () => {
      const dayBlock = extractBlock(indexCss, ':root {')
      const rgbPattern = /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/g
      const tuples = [...dayBlock.matchAll(rgbPattern)].map(m => [parseInt(m[1]),parseInt(m[2]),parseInt(m[3])])
      const legacyWarm = tuples.filter(([r,g,b]) =>
        (r === 241 && g === 94 && b === 140) ||
        (r === 220 && g === 38 && b === 73) ||
        (r === 251 && g === 114 && b === 153) ||
        (r >= 160 && g >= 40 && b >= 230 && (b - r) >= 60)
      )
      expect(
        legacyWarm.length >= 2,
        `日间 :root 旧暖色硬编码残留 = ${legacyWarm.length} 处（要求 ≥2）：\n`
        + legacyWarm.map(t => `  rgb(${t.join(',')})`).join('\n')
        + `\n\nB 站蓝改色后所有阴影/光晕都换成 0,174,236 / 37,198,252 → 「所有东西都变成蓝色」。\n`
        + `必须回滚还原粉紫金的硬编码发光（shadow-glow-pink / glow-breath / bg-glow 等）。`,
      ).toBe(true)
    })

    it('夜间 html.dark 硬编码必须至少有 3 处匹配旧霓虹色（251,114,153 / 244,63,94 / 168,85,247 / 67,56,202）', () => {
      const nightBlock = extractBlock(indexCss, 'html.dark {')
      const rgbPattern = /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/g
      const tuples = [...nightBlock.matchAll(rgbPattern)].map(m => [parseInt(m[1]),parseInt(m[2]),parseInt(m[3])])
      const knownLegacy = tuples.filter(([r,g,b]) =>
        (r === 241 && g === 94 && b === 140) ||
        (r === 251 && g === 114 && b === 153) ||
        (r === 244 && g === 63 && b === 94) ||
        (r === 220 && g === 38 && b === 73) ||
        (r === 147 && g === 51 && b === 234) ||
        (r === 168 && g === 85 && b === 247)
      )
      expect(
        knownLegacy.length >= 3,
        `夜间 html.dark 旧霓虹色硬编码 = ${knownLegacy.length} 处（要求 ≥3）：\n`
        + knownLegacy.map(t => `  rgb(${t.join(',')})`).join('\n')
        + `\n\nB 站蓝改色把 22,188,255 / 66,210,255 硬编码铺满所有发光 → 整站蓝色，用户拒绝必须回滚。`,
      ).toBe(true)
    })
  })
})

// ═══════════════════════════════════════════════════════════════════
// Sidebar 局部 B 站蓝改色（用户明确：先从侧边栏开始，拒绝整站蓝）
//   语义：新增独立 bili-* 通道 + Tailwind bili 语义色，绝不污染原 neon-*
//   范围：①刷新按钮（B 站蓝底 + 白字白 icon 悬浮）
//         ②我的收藏（字色/边框/Star icon 全蓝）
//         ③激活 tab 高亮竖条（B 站蓝浅→深渐变）
//         ④复选框等小细节（B 站蓝色）
// ═══════════════════════════════════════════════════════════════════
describe('[Sidebar Bili-Blue] 侧边栏局部 B 站蓝（不污染全局 neon）', () => {
  let sidebarJsx, indexCss

  beforeAll(() => {
    const sideCandidates = [resolve(__dirname, 'src/components/Sidebar.jsx'), resolve(__dirname, 'Sidebar.jsx')]
    sidebarJsx = sideCandidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(sidebarJsx, '找不到 Sidebar.jsx').not.toBe(null)
    const cssCandidates = [resolve(__dirname, 'src/index.css'), resolve(__dirname, 'index.css')]
    indexCss = cssCandidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(indexCss, '找不到 index.css').not.toBe(null)
  })

  describe('1. Tailwind + CSS 变量：新增独立 bili 语义通道', () => {
    it('tailwind.config.js 必须注册 bili 颜色组（default/dark 两档，绑定 --bili-default / --bili-dark）', () => {
      const hasBiliGroup = /bili\s*:\s*\{/.test(tailwindCfgRaw)
      const hasDefaultBind = /bili-default/ .test(tailwindCfgRaw) && /default\s*:/.test(tailwindCfgRaw)
      const hasDarkBind    = /bili-dark/    .test(tailwindCfgRaw) && /dark\s*:/.test(tailwindCfgRaw)
      expect(
        hasBiliGroup && hasDefaultBind && hasDarkBind,
        `tailwind.config.js 缺少独立 bili 语义色组。\n`
        + `用户明确：「不要所有东西变成蓝色」，因此必须用独立 bili-* 通道，\n`
        + `禁止直接拿 neon-pink / neon-cyan 改值污染全局。\n`
        + `当前 tailwind.config.js:\n`
        + `  has bili group: ${hasBiliGroup}\n  has --bili-default bind: ${hasDefaultBind}\n  has --bili-dark bind: ${hasDarkBind}`,
      ).toBe(true)
    })

    it('日间 :root 必须定义 --bili-default = B 站品牌蓝 rgb(0,174,236) ±3（经典 #00AEEC）', () => {
      const m = indexCss.match(/--bili-default\s*:\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*;/)
      expect(m, '日间 :root 必须声明 --bili-default CSS 变量（独立通道，非 neon）').not.toBe(null)
      const [r, g, b] = [parseInt(m[1],10), parseInt(m[2],10), parseInt(m[3],10)]
      const isBili = (Math.abs(r-0)<=3 && Math.abs(g-174)<=3 && Math.abs(b-236)<=3)
      expect(
        isBili,
        `--bili-default = rgb(${r},${g},${b})，要求 = B 站品牌蓝 rgb(0,174,236) ±3 (#00AEEC)。\n`
        + `（侧边栏局部蓝色专用，不影响全局粉紫金）`,
      ).toBe(true)
    })

    it('夜间 html.dark 必须定义 --bili-dark = B 站亮夜蓝 rgb(22,188,255) ±6 (#16BCFF，夜间更饱和更亮)', () => {
      // 夜间块内的 bili-dark 声明
      const nightRe = /html\.dark\s*\{[\s\S]*?--bili-dark\s*:\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*;/
      const m = indexCss.match(nightRe)
      expect(m, 'html.dark 块内必须声明 --bili-dark 亮蓝（夜间高亮条/按钮背景更饱和更亮）').not.toBe(null)
      const [r, g, b] = [parseInt(m[1],10), parseInt(m[2],10), parseInt(m[3],10)]
      const isBiliNight = (Math.abs(r-22)<=6 && Math.abs(g-188)<=6 && Math.abs(b-255)<=6)
      expect(
        isBiliNight,
        `夜间 --bili-dark = rgb(${r},${g},${b})，要求 = B 站亮夜蓝 rgb(22,188,255) ±6 (#16BCFF)。`,
      ).toBe(true)
    })
  })

})

describe('[Sidebar Bili-Blue · Checkbox · LeftBar] 复选框左侧小蓝条 = 渐变色', () => {
  let setupJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/UpTrendsSetup.jsx'),
      resolve(__dirname, 'UpTrendsSetup.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/UpTrendsSetup.jsx',
    ]
    setupJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(setupJsx, '找不到 UpTrendsSetup.jsx').not.toBe(null)
  })

  it('复选框选中行（isSelected 或 isAdded 态）左侧必须有 w-[3px] + bg-gradient-to-b from-bili-default to-bili-dark 渐变竖条，禁止纯 bg-bili-default', () => {
    // 注意：map 内变量解构是先 const isSelected=selected.has(up.mid) 再 return <div key={up.mid}>，
    //       所以从 key 往后会先遇到 const isSelected=... 导致 rowRe 前向扫描 = isSelected 永远在前面（负距离）。
    //       为了测试契约语义稳定，改为全文件逐断言（不依赖行内变量/return 顺序）：
    // ① 行容器 flex items-center gap-3 px-4 py-3 必须带 relative（绝对定位小蓝条的前提）
    // ② 必须出现 isAdded 或 isSelected 的 {cond && (<span className="absolute left-0 w-[3px] bg-gradient-to-b from-bili-default to-bili-dark"/>)}
    // ③ 禁止单色 bg-bili-default 的 left bar（显扁平）
    const rowWrapRe = /<div\s+key=\{up\.mid\}[\s\S]{0,400}?className=\{[`'"][\s\S]{0,260}?flex\s+items-center[\s\S]{0,80}?\brelative\b[\s\S]{0,20}?\boverflow-hidden\b/
    const rowHasRelative = rowWrapRe.test(setupJsx) || /<div\s+key=\{up\.mid\}[\s\S]{0,600}?className=\{[`'"][\s\S]{0,260}?\brelative\b[\s\S]{0,300}?overflow-hidden\b/.test(setupJsx)
    // Left bar 最简语义：同一个 span 的 class 属性字符串里 同时包含 absolute + w-[3px] + bg-gradient-to-b + from-bili-default + to-bili-dark
    const leftBarClsRe = /className\s*=\s*"[^"]*?absolute[^"]*?w-\[3px\][^"]*?bg-gradient-to-b[^"]*?from-bili-default[^"]*?to-bili-dark[^"]*?"/
    const leftBarCondRe = /(isSelected\s*\|\|\s*isAdded|isAdded\s*\|\|\s*isSelected|isSelected|isAdded)\s*&&\s*\(\s*<span/
    const hasGradientBar = leftBarClsRe.test(setupJsx) && leftBarCondRe.test(setupJsx)
    // 禁止单色 bg-bili-default left bar
    const solidBarRe = /className\s*=\s*"[^"]*?(absolute|left-0)[^"]*?w-\[3px\][^"]*?bg-bili-default\b(?!\/)[^"]*?"/
    const noSolidBar = !solidBarRe.test(setupJsx)
    expect(
      rowHasRelative && hasGradientBar && noSolidBar,
      `复选框左侧「小蓝条」必须渐变色，当前不符：\n`
      + `  行容器 relative + overflow-hidden（必须） : ${rowHasRelative}\n`
      + `  isSelected/isAdded → same className 内 absolute + w-[3px] + from-bili-default → to-bili-dark 渐变（必须）: ${hasGradientBar}\n`
      + `    └─ leftBarClsRe(同className内 渐变完整链): ${leftBarClsRe.test(setupJsx)}   leftBarCondRe(条件包裹): ${leftBarCondRe.test(setupJsx)}\n`
      + `  禁止单色 bg-bili-default 小蓝条 : ${noSolidBar}\n\n`
      + `正确写法：行容器 className += " relative overflow-hidden"；复选框前追加：\n`
      + `  {(isSelected || isAdded) && (<span className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-bili-default to-bili-dark" />)}\n`,
    ).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════
// 复选框等小细节：UpTrendsSetup.jsx 复选框 CheckSquare/Square → B 站蓝色
// ═══════════════════════════════════════════════════════════════════
describe('[Sidebar Bili-Blue · Checkbox] UpTrendsSetup 复选框：B 站蓝色', () => {
  let setupJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/UpTrendsSetup.jsx'),
      resolve(__dirname, 'UpTrendsSetup.jsx'),
      // 工作路径 dash/ 副本可能不存在；若不存在则走 F 盘主项目
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/UpTrendsSetup.jsx',
    ]
    setupJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(setupJsx, '找不到 UpTrendsSetup.jsx（复选框在该文件中）').not.toBe(null)
  })

  it('复选框选中态 color 必须 = text-bili-default（B 站蓝），禁止再写不存在的 text-primary-500', () => {
    // Checkbox block：<button ... onClick={() => toggle(up.mid)} ...>
    const re = /<button[\s\S]{0,500}?toggle\(up\.mid\)[\s\S]{0,1200}?<\/button>/
    const m = setupJsx.match(re)
    expect(m, '找不到复选框 toggle(up.mid) 按钮块').not.toBe(null)
    const t = m[0]
    // 选中文案
    const selectedLineRe = /isSelected\s*[\r\n\s]*\?[\s\S]*?text-([a-zA-Z0-9-]+)/
    const selMatch = t.match(selectedLineRe)
    const selectedColor = selMatch ? selMatch[1] : null
    // hover 文案
    const hoverLineRe = /hover:text-([a-zA-Z0-9-]+)/g
    const hoverColors = [...t.matchAll(hoverLineRe)].map(x => x[1])
    const hasBiliSelected = selectedColor === 'bili-default'
    const hoverHasBili = hoverColors.some(c => c.startsWith('bili'))
    // 绝对禁止写 text-primary-500（Tailwind 里根本没定义 primary，=透明=看不到）
    const noPrimary500 = !/text-primary-500/.test(t) && !/text-primary-600/.test(t) && !/text-primary-400/.test(t)
    expect(
      hasBiliSelected && hoverHasBili && noPrimary500,
      `复选框颜色不符合（要求选中 & hover = B 站蓝 text-bili-default；禁止不存在的 text-primary-500）：\n`
      + `  isSelected → color: ${selectedColor}  (需要 bili-default)\n`
      + `  hover colors: ${hoverColors.join(', ')} (需要 bili-*)\n`
      + `  禁止 text-primary-xxx: ${noPrimary500}\n\n按钮块:\n${t.slice(0, 700)}`,
    ).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════
// Sidebar UX：默认全部展开 + 折叠按钮重设计
//   用户诉求：① 侧边栏默认全部展开（不是只展开激活 tab 所在组）
//             ② 折叠按钮不好看 → 废除外挂在岛右边缘的 22×42 竖长胶囊
//                （半悬岛外像「疙瘩」，破坏悬浮岛完整轮廓，且与岛内按钮风格割裂）
//   新方案：折叠按钮融入 BrandHeader 岛内，与主题切换按钮（Sun/Moon）并排成组，
//           复用 kb-icon-btn（36×36 圆角、与现有图标按钮视觉完全统一）；
//           collapsed 态时显示在 logo 正下方居中。
// ═══════════════════════════════════════════════════════════════════
// Sidebar behavior and access controls are exercised in src/components/Sidebar.test.jsx.

describe('[Section Icon] 去掉圆角矩形底+Trophy 改为白色', () => {
  let appJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/App.jsx'),
      resolve(__dirname, 'App.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/App.jsx',
    ]
    appJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(appJsx, '找不到 App.jsx').not.toBe(null)
  })

  it('1. Section 组件 icon 包装 span 禁止使用 w-8 h-8 rounded-xl 圆角矩形底', () => {
    // 定位到 function Section 定义区域
    const sectStart = appJsx.indexOf('function Section')
    const nextFnStart = appJsx.indexOf('\nfunction ', sectStart + 1)
    const body = appJsx.slice(sectStart, nextFnStart > 0 ? nextFnStart : sectStart + 3000)
    const hasForbiddenSpan = /w-8\s+h-8\s+rounded-xl\s+bg-white\/?5/.test(body)
    expect(
      !hasForbiddenSpan,
      `Section 组件的 icon 禁止用 w-8 h-8 rounded-xl bg-white/5 做圆角矩形底包装。\n\nSection 片段:\n${body.slice(0, 1200)}`,
    ).toBe(true)
  })

  // DashboardRanking 图标的实际主题颜色由 verify-dashboard-ranking.mjs 校验。
})

// ═══════════════════════════════════════════════════════════════════
// PageHeader 组件 icon 改款：去掉 w-11 h-11 rounded-2xl 渐变圆角矩形底
//   用户原话（第二次明确位置）：
//     「鬼畜榜，热梗，潜力视频，梗素材库，这些板块的最顶上的标题旁边的icon」
//     —— 即每个 tab 页面顶部的 PageHeader（不是侧边栏 Sidebar、不是 Section）。
//   根因：PageHeader 用
//     <span className="inline-flex ... w-11 h-11 rounded-2xl
//            bg-gradient-to-br from-neon-pink to-neon-cyan text-white
//            shadow-glow-pink">{icon}</span>
//   把标题左侧图标套进一个粉→青渐变圆角矩形，用户觉得「渐变底很丑」。
//   修复：
//     1) PageHeader 组件根容器里禁止再出现上述渐变圆角矩形底包装；
//     2) 四个点名板块（鬼畜区排行榜 / 热梗库 / 鬼畜潜力视频 / 梗素材库）
//        的 PageHeader 图标颜色改为白色（text-white / text-haze-50），
//        禁止再用 neon-amber/rose/pink 等彩色。
// ═══════════════════════════════════════════════════════════════════
describe('[PageHeader Icon] 去掉渐变圆角矩形底+4板块图标改白色', () => {
  let appJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/App.jsx'),
      resolve(__dirname, 'App.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/App.jsx',
    ]
    appJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(appJsx, '找不到 App.jsx').not.toBe(null)
  })

  it('1. PageHeader 组件 icon 包装 span 禁止使用 bg-gradient-to-br / from-neon-pink / to-neon-cyan / shadow-glow-pink 圆角矩形底', () => {
    const sectStart = appJsx.indexOf('function PageHeader')
    const nextFnStart = appJsx.indexOf('\nfunction ', sectStart + 1)
    const body = appJsx.slice(sectStart, nextFnStart > 0 ? nextFnStart : sectStart + 2500)
    const forbidden = [
      ['bg-gradient-to-br', /bg-gradient-to-br/],
      ['from-neon-pink', /from-neon-pink/],
      ['to-neon-cyan', /to-neon-cyan/],
      ['shadow-glow-pink', /shadow-glow-pink/],
    ]
    const violations = forbidden.filter(([, re]) => re.test(body)).map(([n]) => n)
    expect(
      violations.length === 0,
      `PageHeader 组件的 icon 禁止套渐变圆角矩形底。违反项：${violations.join('、') || '无'}\n\nPageHeader 片段:\n${body.slice(0, 900)}`,
    ).toBe(true)
  })

  it('合并后的板块使用统一标题并继承主题文字颜色', () => {
    expect(appJsx).not.toContain('title="梗素材库"')
    for (const title of ['鬼畜区排行榜', '热梗库', '鬼畜潜力视频']) {
      const start = appJsx.indexOf('<ContentHeading backToTopTarget title="' + title + '"')
      expect(start).toBeGreaterThan(-1)
      expect(appJsx.slice(start, appJsx.indexOf('description=', start))).not.toMatch(/text-neon-/)
    }
    expect(readFileSync(resolve(__dirname, 'src/components/ContentHeading.css'), 'utf8')).toContain('color: rgb(var(--haze-50))')

  })
})

// ═══════════════════════════════════════════════════════════════════
// CommentList（神评论精选）UI 统一到 kb 主题
//   用户诉求：「神评论精选板块的 UI 和其他业务不一样了，做统一」
//   根因：CommentList.jsx 用了 bilibili 浅色 slate 系（bg-white / text-slate-* /
//         border-slate-* / bg-amber-50 / bg-red-50 / bg-orange-50 / bg-blue-50），
//         而看板其他板块（MemeCard / VideoCard / 弹幕热词升温榜）都是
//         kb-card 深色主题（kb-card + text-haze-* + text-neon-* + border-white/5）。
//   修复规则：
//     1) 禁止再出现 slate / bg-white / bg-*-50 等浅色「非本看板」的 Tailwind 类；
//     2) 必须使用 kb-card 容器 + text-haze-* 文字 + text-neon-* 强调色；
//     3) 分隔线/弱化边框统一 border-white/5 或 divide-white/5。
// ═══════════════════════════════════════════════════════════════════
describe('[CommentList UI] 神评论精选统一到 kb 深色主题', () => {
  let commentJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/CommentList.jsx'),
      resolve(__dirname, 'components/CommentList.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/CommentList.jsx',
    ]
    commentJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(commentJsx, '找不到 CommentList.jsx').not.toBe(null)
  })

  it('1. 禁止残留浅色 slate / 白底 / 淡色系类（旧 bilibili 浅色风格，与其他板块不一致的元凶）', () => {
    const forbidden = [
      ['bg-white', /bg-white(?![/\w])/],
      ['text-slate-', /text-slate-/],
      ['border-slate-', /border-slate-/],
      ['divide-slate-', /divide-slate-/],
      ['bg-slate-', /bg-slate-/],
      ['hover:bg-amber-50', /hover:bg-amber-50/],
      ['hover:bg-slate-50', /hover:bg-slate-50/],
      ['bg-amber-50', /bg-amber-50/],
      ['bg-red-50', /bg-red-50/],
      ['bg-orange-50', /bg-orange-50/],
      ['bg-blue-50', /bg-blue-50/],
      ['text-yellow-400', /text-yellow-400/],
    ]
    const violations = forbidden.filter(([, re]) => re.test(commentJsx)).map(([n]) => n)
    expect(
      violations.length === 0,
      `CommentList.jsx 禁止残留浅色 slate/白底/淡色类（违反=UI 未统一）：${violations.join('、') || '无'}`,
    ).toBe(true)
  })

  it('2. 必须使用 kb 主题：kb-card 容器 + text-haze-* 文字 + text-neon-* 强调色', () => {
    const hasKbCard = /\bkb-card\b/.test(commentJsx)
    const hasHazeText = /text-haze-/.test(commentJsx)
    const hasNeonAccent = /text-neon-/.test(commentJsx)
    expect(
      hasKbCard && hasHazeText && hasNeonAccent,
      `CommentList 必须迁移到 kb 主题：\n`
      + `  用 kb-card 容器    : ${hasKbCard}\n`
      + `  用 text-haze-* 文字: ${hasHazeText}\n`
      + `  用 text-neon-* 强调: ${hasNeonAccent}`,
    ).toBe(true)
  })

  it('3. 列表分隔线使用 white/5，来源与认可使用无框主题文字标签', () => {
    const hasWhiteBorder = /border-white\/5|divide-white\/5/.test(commentJsx)
    const hasThemeLabels = /kb-label--rose/.test(commentJsx) && /kb-label--amber/.test(commentJsx)
    const hasBoxedChip = /\bkb-chip\b/.test(commentJsx)
    expect(
      hasWhiteBorder && hasThemeLabels && !hasBoxedChip,
      `CommentList 分隔/文字标签未统一：\n`
      + `  用 border/divide-white/5: ${hasWhiteBorder}\n`
      + `  使用主题文字标签       : ${hasThemeLabels}\n`
      + `  残留圆角徽章           : ${hasBoxedChip}`,
    ).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════
// CommentList 封面：两个模式都能看到被评论视频的封面
//   用户诉求：「我希望能看到被评论视频的封面」
//   根因：compact 模式（总览侧栏「神评论」板块，App.jsx 用 <CommentList compact />）
//         完全没有渲染 source_cover，导致该视图看不到封面；
//         完整「神评论精选」tab（非 compact）虽然有右侧封面列，但也太窄。
//   修复：
//     1) compact 模式在每条评论左侧加一个视频封面缩略图（16:9，圆角，bg-void-700 fallback）；
//     2) 非 compact 右侧封面列适当加宽，封面更明显。
//   断言依据：`proxyImage(comment.source_cover)` 至少出现 2 次 = compact + 主分支都渲染封面。
// ═══════════════════════════════════════════════════════════════════
describe('[CommentList Cover] 两个模式都显示被评论视频封面', () => {
  let commentJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/CommentList.jsx'),
      resolve(__dirname, 'components/CommentList.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/CommentList.jsx',
    ]
    commentJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(commentJsx, '找不到 CommentList.jsx').not.toBe(null)
  })

  it('1. compact 与主分支都必须渲染 source_cover 封面（proxyImage(comment.source_cover) 至少 2 处）', () => {
    const coverCount = (commentJsx.match(/proxyImage\(comment\.source_cover\)/g) || []).length
    expect(
      coverCount >= 2,
      `CommentList 必须让 compact 模式也能显示封面（当前仅 ${coverCount} 处，需 ≥2 处：compact + 主分支）`,
    ).toBe(true)
  })

  it('2. compact 封面缩略图采用圆角 + bg-void-700 fallback（与 VideoCard 封面风格一致）', () => {
    const compactBlock = commentJsx.slice(commentJsx.indexOf('if (compact)'))
    const hasRoundedCover = /rounded-(xl|lg)\s+overflow-hidden\s+bg-void-700/.test(compactBlock)
      || /rounded-(xl|lg)[^>]*overflow-hidden[\s\S]{0,120}bg-void-700/.test(compactBlock)
    expect(
      hasRoundedCover,
      `compact 封面缩略图必须圆角 + bg-void-700 占位底（统一视频封面风格）`,
    ).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════
// CommentList 跳转定位：点击评论跳视频后定位到具体评论
//   用户诉求：「点击神评论可以跳转到本视频，我希望再进一步，
//             可以跳转到视频后定位到本评论的位置」
//   B站定位机制：视频 URL + #reply + 评论 rpid，
//     例 https://www.bilibili.com/video/BVxxx/#reply1621163746
//   因此：
//     1) 后端 get_golden_comments 已保存 rpid（见 test_golden_comments.py::test_rpid_preserved）
//     2) 前端 videoUrl 拼接 `#reply{rpid}` 锚点（仅当 rpid 存在时）
// ═══════════════════════════════════════════════════════════════════
describe('[CommentList Jump] 跳转视频并定位到具体评论', () => {
  let commentJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/CommentList.jsx'),
      resolve(__dirname, 'components/CommentList.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/CommentList.jsx',
    ]
    commentJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(commentJsx, '找不到 CommentList.jsx').not.toBe(null)
  })

  it('1. videoUrl 拼接必须包含 #reply 锚点 + comment.rpid，用于定位到具体评论', () => {
    const hasReplyAnchor = /#reply/.test(commentJsx)
    const hasRpid = /comment\.rpid/.test(commentJsx)
    expect(
      hasReplyAnchor && hasRpid,
      `videoUrl 必须拼接 #reply + comment.rpid 定位锚点：\n`
      + `  含 #reply 锚点      : ${hasReplyAnchor}\n`
      + `  含 comment.rpid    : ${hasRpid}`,
    ).toBe(true)
  })
})


// ═══════════════════════════════════════════════════════════════════
// [Access Control] 公网多用户：收藏隔离 + 账号保护（前端配合）
// 后端契约：
//   收藏归属 = 管理员口令(X-Write-Token) → 'admin'；否则 X-Visitor-Id(浏览器 UUID)
//   /api/bili-auth/* 与刷新数据 → 仅管理员
// ═══════════════════════════════════════════════════════════════════

describe('[Access Control · api.js] 访客身份与管理员凭证', () => {
  let apiJs
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/utils/api.js'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/utils/api.js',
    ]
    apiJs = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(apiJs, '找不到 api.js').not.toBe(null)
  })

  it('1. 访客身份：localStorage 持久化的浏览器 UUID（kichu_visitor_id），缺失时自动生成', () => {
    const hasKey = /kichu_visitor_id/.test(apiJs)
    const hasUuid = /randomUUID|crypto\.getRandomValues/.test(apiJs)
    expect(
      hasKey && hasUuid,
      `访客身份实现：kichu_visitor_id=${hasKey}, UUID 生成=${hasUuid}`,
    ).toBe(true)
  })

  it('2. 请求统一携带 X-Visitor-Id 头（收藏归属标识）', () => {
    expect(/X-Visitor-Id/.test(apiJs), '请求头必须包含 X-Visitor-Id').toBe(true)
  })

  it('3. 管理员凭证跟随所有请求（含 GET）：X-Write-Token 不再只挂在写操作上', () => {
    // 收藏归属与 bili-auth 守卫都依赖 GET 请求携带口令
    expect(/X-Write-Token/.test(apiJs), '必须发送 X-Write-Token').toBe(true)
    const writeOnlyGate = /isWrite\s*\?\s*getWriteToken\(\)/.test(apiJs)
    expect(
      !writeOnlyGate,
      '口令不能只在 isWrite 时携带——GET /api/favorites 与 /api/bili-auth/user 需要管理员身份',
    ).toBe(true)
  })

  it('4. 管理员登录入口：adminLogin（交互式，401 时弹窗）与 verifyAdminSilent（启动静默校验）', () => {
    const hasLogin = /adminLogin/.test(apiJs)
    const hasSilent = /verifyAdminSilent/.test(apiJs)
    const hasVerifyUrl = /\/auth\/verify/.test(apiJs)
    expect(hasLogin && hasSilent && hasVerifyUrl, `adminLogin=${hasLogin}, verifyAdminSilent=${hasSilent}, /auth/verify=${hasVerifyUrl}`).toBe(true)
  })
})

describe('[Access Control · App.jsx] 管理员状态与门禁接线', () => {
  let appJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/App.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/App.jsx',
    ]
    appJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(appJsx, '找不到 App.jsx').not.toBe(null)
  })

  it('1. isAdmin 状态存在，且启动时静默校验本地凭证（过期自动失效）', () => {
    const hasState = /isAdmin/.test(appJsx)
    const hasSilentVerify = /verifyAdminSilent/.test(appJsx)
    expect(hasState && hasSilentVerify, `isAdmin=${hasState}, verifyAdminSilent=${hasSilentVerify}`).toBe(true)
  })

  it('2. 启动身份判定走 /auth/me 三态链（refreshIdentity），不再探测采集账号接口', () => {
    const hasRefresh = /refreshIdentity/.test(appJsx)
    const callsAuthMe = /api\.getAuthMe/.test(appJsx)
    const noCheckBili = !/checkBiliLogin/.test(appJsx)
    expect(
      hasRefresh && callsAuthMe && noCheckBili,
      `refreshIdentity=${hasRefresh}, api.getAuthMe=${callsAuthMe}, checkBiliLogin残留=${!noCheckBili}`,
    ).toBe(true)
  })

  it('3. 管理员登录流程：handleAdminLogin → api.adminLogin，成功后经 refreshIdentity 重判身份并刷新收藏', () => {
    const hasHandler = /handleAdminLogin/.test(appJsx)
    const callsLogin = /api\.adminLogin/.test(appJsx)
    const refreshAfter = /handleAdminLogin[\s\S]{0,500}refreshIdentity\(\)/.test(appJsx)
    expect(
      hasHandler && callsLogin && refreshAfter,
      `handleAdminLogin=${hasHandler}, api.adminLogin=${callsLogin}, 成功后refreshIdentity=${refreshAfter}`,
    ).toBe(true)
  })

  it('4. 向 Sidebar 传递 isAdmin 与 onAdminLogin', () => {
    expect(/isAdmin=\{/.test(appJsx), 'Sidebar 需要 isAdmin prop').toBe(true)
    expect(/onAdminLogin=\{/.test(appJsx), 'Sidebar 需要 onAdminLogin prop').toBe(true)
  })

  it('5. 登录下线期间收藏写入仍经过门禁，且不挂载二维码弹窗', () => {
    expect(/handleAddFavorite[\s\S]{0,80}requireLogin\(\)/.test(appJsx)).toBe(true)
    expect(/handleRemoveFavorite[\s\S]{0,80}requireLogin\(\)/.test(appJsx)).toBe(true)
    expect(appJsx).not.toContain('<BilibiliLogin')
  })

  it('6. 无权限轻提示：onDevBlocked 触发 flashNotice，普通用户点开发者后台提示「需要管理员权限」', () => {
    const hasFlash = /flashNotice/.test(appJsx)
    const hasDevBlocked = /onDevBlocked=\{/.test(appJsx)
    const msg = /需要管理员权限/.test(appJsx)
    expect(hasFlash && hasDevBlocked && msg, `flashNotice=${hasFlash}, onDevBlocked=${hasDevBlocked}, 文案=${msg}`).toBe(true)
  })
})

// Sidebar behavior and access controls are exercised in src/components/Sidebar.test.jsx.

describe('[UP Requests · api.js] 申请/审核 6 个接口方法', () => {
  let apiJs
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/utils/api.js'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/utils/api.js',
    ]
    apiJs = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(apiJs, '找不到 api.js').not.toBe(null)
  })

  it('1. 搜索代理 searchUps：GET /up-trends/search?keyword=（encodeURIComponent）', () => {
    const hasMethod = /searchUps:\s*\(\s*keyword\s*\)\s*=>/.test(apiJs)
    const hasPath = /\/up-trends\/search\?keyword=/.test(apiJs)
    const hasEncode = /encodeURIComponent\(\s*keyword\s*\)/.test(apiJs)
    expect(hasMethod && hasPath && hasEncode, `searchUps=${hasMethod}, 路径=${hasPath}, encodeURIComponent=${hasEncode}`).toBe(true)
  })

  it('2. 提交申请 submitUpRequest(mid, reason)：POST /up-trends/requests', () => {
    const hasMethod = /submitUpRequest:\s*\(\s*mid\s*,\s*reason\s*=\s*['"]{2}\s*,\s*request_type\s*=\s*['"]add['"]\s*\)\s*=>/.test(apiJs)
    const hasPath = /['`]\/up-trends\/requests['`]\s*,\s*\{\s*method:\s*['"]POST['"]/.test(apiJs)
    expect(hasMethod && hasPath, `submitUpRequest 签名(理由默认空串)=${hasMethod}, POST 路径=${hasPath}`).toBe(true)
  })

  it('3. 我的申请 getMyUpRequests / 撤回 withdrawUpRequest(id)', () => {
    const mine = /getMyUpRequests:\s*\(\s*\)\s*=>\s*request\(['"]\/up-trends\/requests\/mine['"]\)/.test(apiJs)
    const wd = /withdrawUpRequest:\s*\(\s*id\s*\)\s*=>\s*request\(`\/up-trends\/requests\/\$\{id\}\/withdraw`/.test(apiJs)
    expect(mine && wd, `mine=${mine}, withdraw=${wd}`).toBe(true)
  })

  it('4. 站长审核 adminGetUpRequests + reviewUpRequest(id, action, reason)', () => {
    const list = /adminGetUpRequests:\s*\(\s*\)\s*=>\s*request\(['"]\/up-trends\/requests['"]\)/.test(apiJs)
    const review = /reviewUpRequest:\s*\(\s*id\s*,\s*action\s*,\s*reason/.test(apiJs)
    const reviewPath = /\/up-trends\/requests\/\$\{id\}\/review/.test(apiJs)
    expect(list && review && reviewPath, `列表=${list}, 审核签名=${review}, 审核路径=${reviewPath}`).toBe(true)
  })
})

describe('[UP Requests · UpRequestModal] 访客申请弹窗（搜索+粘贴混合入口）', () => {
  let modalJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/UpRequestModal.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/UpRequestModal.jsx',
    ]
    modalJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(modalJsx, '找不到 UpRequestModal.jsx').not.toBe(null)
  })

  it('1. 昵称搜索：调 api.searchUps 并渲染结果（头像/昵称/粉丝数）', () => {
    const callsSearch = /api\.searchUps\(/.test(modalJsx)
    const hasFace = /face/.test(modalJsx)
    const hasFans = /fans/.test(modalJsx)
    expect(callsSearch && hasFace && hasFans, `searchUps 调用=${callsSearch}, face=${hasFace}, fans=${hasFans}`).toBe(true)
  })

  it('2. 粘贴链接降级入口：解析 space.bilibili.com/<mid> 提交（搜索不可用时提示）', () => {
    const hasParse = /space\.bilibili\.com/.test(modalJsx)
    const hasFallback = /粘贴/.test(modalJsx)
    expect(hasParse && hasFallback, `链接解析=${hasParse}, 粘贴降级提示=${hasFallback}`).toBe(true)
  })

  it('3. 申请理由选填：无 required 阻断，提交带 reason（可空）', () => {
    // 选填 = 输入框 placeholder 提示 + submitUpRequest 始终可带空理由
    const hasReason = /reason/.test(modalJsx)
    const noRequired = !/reason[^>]*required/.test(modalJsx)
    expect(hasReason && noRequired, `reason 字段=${hasReason}, 无 required 阻断=${noRequired}`).toBe(true)
  })

  it('4. 我的申请：pending 可撤回（api.withdrawUpRequest），processed 状态徽章 + 拒绝理由可见', () => {
    const hasMine = /getMyUpRequests/.test(modalJsx)
    const hasWithdraw = /api\.withdrawUpRequest\(/.test(modalJsx)
    const hasRejectReason = /reject_reason/.test(modalJsx)
    const hasStatus = /status/.test(modalJsx)
    expect(hasMine && hasWithdraw && hasRejectReason && hasStatus,
      `mine=${hasMine}, 撤回=${hasWithdraw}, reject_reason=${hasRejectReason}, status=${hasStatus}`).toBe(true)
  })

  it('5. 错误分级提示：限流/重复/已在名单等 code 展示给访客', () => {
    const hasMessage = /message/.test(modalJsx)
    const hasErrorState = /error|Error/.test(modalJsx)
    expect(hasMessage && hasErrorState, `message 展示=${hasMessage}, 错误状态=${hasErrorState}`).toBe(true)
  })
})

describe('[UP Requests · UpRequestsAdmin] 站长审核弹窗', () => {
  let adminJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/UpRequestsAdmin.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/UpRequestsAdmin.jsx',
    ]
    adminJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(adminJsx, '找不到 UpRequestsAdmin.jsx').not.toBe(null)
  })

  it('1. 审核列表：调 api.adminGetUpRequests 渲染 pending（快照免开B站）', () => {
    const callsList = /api\.adminGetUpRequests\(/.test(adminJsx)
    const hasUp = /up\.(name|face|fans|sign)|\bup\[/.test(adminJsx)
    expect(callsList && hasUp, `adminGetUpRequests 调用=${callsList}, UP 快照展示=${hasUp}`).toBe(true)
  })

  it('2. 审核操作：通过 api.reviewUpRequest(id, action)；拒绝必填理由（前端校验）', () => {
    const callsReview = /api\.reviewUpRequest\(/.test(adminJsx)
    const hasApprove = /approve/.test(adminJsx)
    const hasReject = /reject/.test(adminJsx)
    const rejectGuard = /reject[\s\S]{0,600}(reason|理由)[\s\S]{0,200}(!|trim|请填|必填)/.test(adminJsx)
      || /(reason|理由)[\s\S]{0,300}reject[\s\S]{0,300}(必填|请填|!)/.test(adminJsx)
    expect(callsReview && hasApprove && hasReject && rejectGuard,
      `review 调用=${callsReview}, approve=${hasApprove}, reject=${hasReject}, 拒绝理由必填校验=${rejectGuard}`).toBe(true)
  })
})

describe('[UP Requests · UpTrends/App] 文案改造与门禁接线', () => {
  let upTrendsJsx, appJsx
  beforeAll(() => {
    const readFirst = (paths) => paths.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    upTrendsJsx = readFirst([
      resolve(__dirname, 'src/components/UpTrends.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/UpTrends.jsx',
    ])
    appJsx = readFirst([
      resolve(__dirname, 'src/App.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/App.jsx',
    ])
    expect(upTrendsJsx, '找不到 UpTrends.jsx').not.toBe(null)
    expect(appJsx, '找不到 App.jsx').not.toBe(null)
  })

  it('1. 标题去"互粉"：显示为 UP主动态（多用户语义，不再是站长互粉圈）', () => {
    const hasOld = /互粉UP主动态/.test(upTrendsJsx)
    const hasNew = />UP主动态|'UP主动态'|"UP主动态"|\{.*\}\s*UP主动态/.test(upTrendsJsx)
    expect(!hasOld && hasNew, `互粉UP主动态 已移除=${!hasOld}, UP主动态 标题=${hasNew}`).toBe(true)
  })

  it('2. 申请入口：渲染 UpRequestModal（import + 弹窗开关）', () => {
    const hasImport = /import\s+UpRequestModal\s+from/.test(upTrendsJsx)
    const hasRender = /<UpRequestModal/.test(upTrendsJsx)
    expect(hasImport && hasRender, `import=${hasImport}, 渲染=${hasRender}`).toBe(true)
  })

  it('3. 管理功能迁出公开页面，后台由 isAdmin 门禁保护', () => {
    expect(upTrendsJsx).not.toMatch(/<UpRequestsAdmin|<UpTrendsSetup/)
    expect(appJsx).not.toContain('<DevConsole')
  })

  it('4. UpTrends 接收 isAdmin prop，App.jsx 渲染时传入', () => {
    const hasProp = /isAdmin/.test(upTrendsJsx)
    const appPasses = /<UpTrends[^>]*isAdmin=\{isAdmin\}/.test(appJsx)
    expect(hasProp && appPasses, `UpTrends isAdmin prop=${hasProp}, App 传参=${appPasses}`).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════
// [Admin Identity] 管理员判定 = 特定B站账号扫码登录（后端 PostgreSQL 名单）
// 后端契约（test_admin_identity.py）：
//   三态判定链：X-Write-Token 超管后门 / HttpOnly Cookie 会话且 mid ∈ 名单 / 访客；
//   身份登录全员开放，凭证和会话 token 只落服务器；
//   采集登录（collect-*）管理员专属，写爬虫 Cookie 文件，与身份解耦；
//   名单增删 /api/admin/accounts，删除保护"至少保留一名"。
// ═══════════════════════════════════════════════════════════════════

describe('[Admin Identity · api.js] 身份与采集接口', () => {
  let apiJs
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/utils/api.js'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/utils/api.js',
    ]
    apiJs = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(apiJs, '找不到 api.js').not.toBe(null)
  })

  it('1. 身份与管理员名单接口：getAuthMe / adminAccounts / addAdminAccount / removeAdminAccount', () => {
    const hasMe = /getAuthMe/.test(apiJs) && /\/auth\/me/.test(apiJs)
    const hasList = /adminAccounts/.test(apiJs) && /\/admin\/accounts/.test(apiJs)
    const hasAdd = /addAdminAccount/.test(apiJs)
    const hasRemove = /removeAdminAccount/.test(apiJs)
    expect(hasMe && hasList && hasAdd && hasRemove, `me=${hasMe}, list=${hasList}, add=${hasAdd}, remove=${hasRemove}`).toBe(true)
  })

  it('2. 采集账号三件套（管理员专属）：collectLogin / collectCheck / collectLogout', () => {
    const hasLogin = /collectLogin/.test(apiJs) && /collect-login/.test(apiJs)
    const hasCheck = /collectCheck/.test(apiJs) && /collect-check/.test(apiJs)
    const hasLogout = /collectLogout/.test(apiJs) && /collect-logout/.test(apiJs)
    expect(hasLogin && hasCheck && hasLogout, `login=${hasLogin}, check=${hasCheck}, logout=${hasLogout}`).toBe(true)
  })
})

describe('[Admin Identity · BilibiliLogin] 双模式扫码登录', () => {
  let loginJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/components/BilibiliLogin.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/BilibiliLogin.jsx',
    ]
    loginJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(loginJsx, '找不到 BilibiliLogin.jsx').not.toBe(null)
  })

  it('1. 退役登录组件不包含二维码请求和轮询', () => {
    expect(loginJsx).not.toMatch(/api\.(getQrcode|collectLogin|checkLogin|collectCheck)|setInterval/)
  })

  it('2. 不消费 B站凭证：组件不出现 cookies / SESSDATA / bili_jct', () => {
    const clean = !/(res\.cookies|\.SESSDATA|bili_jct)/.test(loginJsx)
    expect(clean, '登录组件只处理 user/is_admin，不得触碰凭证字段').toBe(true)
  })
})

describe('[Admin Identity · App.jsx] 三态身份刷新', () => {
  let appJsx
  beforeAll(() => {
    const candidates = [
      resolve(__dirname, 'src/App.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/App.jsx',
    ]
    appJsx = candidates.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    expect(appJsx, '找不到 App.jsx').not.toBe(null)
  })

  it('1. refreshIdentity 统一设置 isAdmin 与 biliUser（来源 /auth/me 的 admin/user 字段）', () => {
    const hasFn = /const refreshIdentity\s*=/.test(appJsx)
    const setsBoth = /refreshIdentity[\s\S]{0,400}setIsAdmin\(!!res\.data\.admin\)[\s\S]{0,200}setBiliUser\(res\.data\.user/.test(appJsx)
    expect(hasFn && setsBoth, `函数定义=${hasFn}, 同步双状态=${setsBoth}`).toBe(true)
  })

  it('2. 写口令登录仍刷新管理员身份', () => {
    expect(/handleAdminLogin[\s\S]{0,300}refreshIdentity\(\)/.test(appJsx)).toBe(true)
    expect(appJsx).not.toContain('setIsAdmin(true)')
  })
})

describe('[Admin Identity · DevConsole] 管理员管理模块', () => {
  let devJsx, panelJsx
  beforeAll(() => {
    const readFirst = (paths) => paths.reduce((acc, p) => { if (acc) return acc; try { return readFileSync(p, 'utf8') } catch (_) { return null } }, null)
    devJsx = readFirst([
      resolve(__dirname, 'src/components/DevConsole.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/DevConsole.jsx',
    ])
    panelJsx = readFirst([
      resolve(__dirname, 'src/components/AdminAccountsPanel.jsx'),
      'F:/作业工程库/鬼畜热度看板/鬼畜热度看板V2.0/frontend/src/components/AdminAccountsPanel.jsx',
    ])
    expect(devJsx, '找不到 DevConsole.jsx').not.toBe(null)
    expect(panelJsx, '找不到 AdminAccountsPanel.jsx').not.toBe(null)
  })

  it('管理员管理通过独立路由按需加载', () => {
    expect(devJsx).toContain("import('./AdminAccountsPanel')")
    expect(devJsx).toContain("'administrators', '管理员管理', AdminAccountsPanel")

  })

  it('2. 名单管理接线：adminAccounts 读取 + 添加 + 删除（带确认）', () => {
    const loads = /api\.adminAccounts\(\)/.test(panelJsx)
    const adds = /api\.addAdminAccount/.test(panelJsx)
    const removes = /api\.removeAdminAccount/.test(panelJsx)
    const confirms = /window\.confirm/.test(panelJsx)
    expect(loads && adds && removes && confirms, `读取=${loads}, 添加=${adds}, 删除=${removes}, 删除确认=${confirms}`).toBe(true)
  })

  it('3. 采集账号保留状态查询和退出，移除扫码登录弹窗', () => {
    expect(panelJsx).toContain('api.getUserInfo()')
    expect(panelJsx).toContain('api.collectLogout')
    expect(panelJsx).not.toContain('<BilibiliLogin')
  })
})

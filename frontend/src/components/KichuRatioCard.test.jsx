// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import * as echarts from 'echarts'
import { JSDOM } from 'jsdom'

// The DOM wrapper needs a browser. Capture its input, then render that exact
// option through the real SVG engine (including its label collision layout).
const boundary = vi.hoisted(() => ({ option: null }))
vi.mock('./EChart', () => ({ default: ({ option }) => { boundary.option = option; return null } }))
vi.mock('../utils/api', () => ({ api: {} }))
import { KichuRatioCard, ActiveUpCard } from './TrendCharts'

const batches = Array.from({ length: 20 }, (_, index) => ({
  created_at: 1790000000 + index * 86400,
  analysis: { summary: {
    total_ups: 10, active_up_count: 5,
    total_videos: 1000, kichu_video_count: index === 19 ? 421 : 554,
  } },
}))

function cardOption(Component, data = batches) {
  boundary.option = null
  renderToStaticMarkup(<Component batches={data} />)
  return boundary.option
}

function labels(chart) {
  const doc = new JSDOM(chart.renderToSVGString(), { contentType: 'image/svg+xml' }).window.document
  return [...doc.querySelectorAll('text')].filter(node => node.style.fontWeight === '600').map(node => ({
    text: node.textContent, color: node.getAttribute('fill'),
  }))
}

function svgChart(option, width = 740) {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height: 200 })
  chart.setOption({ ...option, animation: false })
  return chart
}

describe('鬼畜视频占比显示回归', () => {
  it.each([280, 740])('宽度 %i 下曲线上没有常驻数字和逐点标记', width => {
    const option = cardOption(KichuRatioCard)
    const chart = svgChart(option, width)
    try {
      expect(labels(chart)).toEqual([])
      expect(option.series[0].showSymbol).toBe(false)
      expect(option.series[0].markPoint.data[0].coord).toEqual([19, 42.1])
      expect(chart.renderToSVGString()).toContain('stop-color="rgb(0,174,236)"')
      expect(option.yAxis.max).toBe(60)
    } finally { chart.dispose() }
  })

  it('按北京时间分日，保留当天最后一个有效样本和对应的分子分母', () => {
    const midnight = Date.parse('2026-11-30T00:00:00+08:00') / 1000
    const sample = (offset, count) => ({ created_at: midnight + offset, analysis: {
      summary: { total_ups: 10, total_videos: 100, kichu_video_count: count },
    } })
    const data = [sample(-1, 25), sample(300, 40), sample(0, 32), sample(600, null)]
    const option = cardOption(KichuRatioCard, data)
    expect(option.xAxis.data).toEqual(['11-29', '11-30'])
    expect(option.series[0].data).toEqual([25, 40])
    expect(option.tooltip.formatter([{ dataIndex: 1 }])).toContain('40 / 100')
  })

  it('同一天多批只显示最新占比，真实零占比保留', () => {
    const data = [batches[0], { ...batches[0], created_at: batches[0].created_at + 1,
      analysis: { summary: { total_ups: 10, total_videos: 20, kichu_video_count: 0 } } }]
    const html = renderToStaticMarkup(<KichuRatioCard batches={data} />)
    expect(html).toContain('0.0%')
    expect(html).toContain('至少需要两天')
    expect(cardOption(KichuRatioCard, data)).toBeNull()
  })

  it('活跃人数缺失保留断点，真实零值正常绘制', () => {
    const data = [null, 0, 5].map((count, i) => ({ ...batches[i],
      analysis: { summary: { total_ups: 10, active_up_count: count } } }))
    expect(cardOption(ActiveUpCard, data).series[0].data).toEqual([null, 0, 5])
  })
})

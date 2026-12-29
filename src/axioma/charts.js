/* AXIOMA Analytics / public / adapted for anysale */
import { chartTokens, getChartTheme } from './theme.js'
const number = (value) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value ?? 0)
function base(t) {
  return {
    animationDuration: 350,
    textStyle: { fontFamily: t.fontFamily, color: t.ink },
    tooltip: {
      trigger: 'axis',
      backgroundColor: t.paper,
      borderColor: t.border,
      borderWidth: 1,
      textStyle: { color: t.ink, fontFamily: t.fontFamily },
      extraCssText: 'box-shadow:none;border-radius:8px;padding:12px;font-size:13px;',
      confine: true,
    },
    grid: { top: 24, right: 16, bottom: 30, left: 42, containLabel: false },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: t.muted, fontSize: 12, margin: 16 },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: t.muted, fontSize: 12, formatter: number },
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { lineStyle: { color: t.grid, type: 'dashed' } },
    },
  }
}

import { init, use } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, AriaComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
use([CanvasRenderer, GridComponent, TooltipComponent, BarChart, LineChart, AriaComponent])

// AXIOMA trend widget with two sales measures. Svelte owns the widget lifecycle.
export function mountSalesTrend(element, rows, open) {
  const t = chartTokens(element)
  const chart = init(element, getChartTheme(t), { renderer: 'canvas' })
  const options = base(t)
  options.aria = { enabled: true }
  options.grid = { top: 14, right: 10, bottom: 40, left: 35 }
  options.animation = false
  options.tooltip.renderMode = 'richText'
  options.xAxis.boundaryGap = true
  options.xAxis.data = rows.map((b) => b.label)
  options.xAxis.axisLabel.formatter = (value) => value.split(' — ')[0]
  options.xAxis.axisLabel.hideOverlap = true
  options.series = [
    {
      type: 'bar',
      name: 'Касания',
      data: rows.map((b) => b.touches),
      barMaxWidth: 34,
      itemStyle: { color: t.palette[0], borderRadius: [4, 4, 0, 0] },
    },
    {
      type: 'line',
      name: 'Входящие',
      data: rows.map((b) => b.inbound),
      itemStyle: { color: t.palette[1] },
      showSymbol: rows.length <= 32,
      symbolSize: 6,
      smooth: false,
    },
  ]
  chart.setOption(options)
  chart.on('click', ({ seriesIndex, dataIndex }) =>
    open(seriesIndex ? 'inbound' : 'touches', rows[dataIndex]),
  )
  const observer = new ResizeObserver(() => chart.resize())
  observer.observe(element)
  return () => {
    observer.disconnect()
    chart.dispose()
  }
}

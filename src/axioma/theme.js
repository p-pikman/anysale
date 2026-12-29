/* AXIOMA Analytics / public / adapted for anysale */
function normalizeColor(value) {
  const color = value.trim()
  if (!color || !/^oklch\(|^oklab\(|^color\(/i.test(color)) return color
  // Resolve modern CSS colours in the browser before sending them to renderers.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return color
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data
  return alpha === 255
    ? `rgb(${red}, ${green}, ${blue})`
    : `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`
}

export function chartTokens(element = document.body) {
  const style = getComputedStyle(element)
  const read = (token) => normalizeColor(style.getPropertyValue(token))
  return {
    id: 'emerald',
    ink: read('--s-ink'),
    muted: read('--s-muted'),
    paper: read('--s-paper'),
    canvas: read('--s-canvas'),
    border: read('--s-border'),
    grid: read('--chart-grid'),
    axis: read('--chart-axis'),
    tooltip: read('--chart-tooltip'),
    palette: Array.from({ length: 6 }, (_, index) => read(`--chart-${index + 1}`)),
    fontFamily: style.getPropertyValue('--s-font-family').trim() || 'Stem, Arial, sans-serif',
  }
}

export function getChartTheme(tokens = chartTokens()) {
  const axis = {
    axisLine: { show: false, lineStyle: { color: tokens.axis } },
    axisTick: { show: false },
    axisLabel: { color: tokens.muted, fontFamily: tokens.fontFamily, fontSize: 12, margin: 14 },
    splitLine: { show: false, lineStyle: { color: tokens.grid } },
    nameTextStyle: { color: tokens.muted, fontFamily: tokens.fontFamily },
  }
  return {
    color: tokens.palette,
    backgroundColor: 'transparent',
    textStyle: { color: tokens.ink, fontFamily: tokens.fontFamily, fontSize: 12 },
    title: {
      textStyle: { color: tokens.ink, fontFamily: tokens.fontFamily, fontWeight: 500 },
      subtextStyle: { color: tokens.muted },
    },
    legend: {
      textStyle: { color: tokens.muted, fontFamily: tokens.fontFamily },
      pageTextStyle: { color: tokens.muted },
    },
    tooltip: {
      backgroundColor: tokens.tooltip,
      borderColor: tokens.border,
      borderWidth: 1,
      padding: [12, 16],
      textStyle: { color: tokens.ink, fontFamily: tokens.fontFamily, fontSize: 13 },
      extraCssText: 'box-shadow:none;border-radius:8px;line-height:1.7;',
      axisPointer: {
        lineStyle: { color: tokens.axis, type: 'dashed' },
        crossStyle: { color: tokens.axis },
        shadowStyle: { color: tokens.grid },
      },
    },
    categoryAxis: axis,
    valueAxis: { ...axis, splitLine: { show: true, lineStyle: { color: tokens.grid, type: 'dashed' } } },
    timeAxis: axis,
    logAxis: axis,
    line: {
      symbol: 'circle',
      symbolSize: 5,
      showSymbol: false,
      smooth: 0.25,
      lineStyle: { width: 2.5 },
    },
    bar: { barMaxWidth: 28, itemStyle: { borderRadius: [3, 3, 0, 0] } },
    pie: {
      itemStyle: { borderColor: tokens.paper, borderWidth: 3 },
      label: { color: tokens.ink },
      labelLine: { lineStyle: { color: tokens.axis } },
    },
    radar: {
      axisName: { color: tokens.muted },
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLine: { lineStyle: { color: tokens.grid } },
    },
    visualMap: { textStyle: { color: tokens.muted } },
    dataZoom: {
      textStyle: { color: tokens.muted },
      borderColor: tokens.border,
      backgroundColor: tokens.canvas,
      fillerColor: tokens.grid,
    },
    toolbox: { iconStyle: { borderColor: tokens.muted } },
  }
}

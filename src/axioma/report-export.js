/* AXIOMA Analytics / public / adapted for anysale */
function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function downloadCsv(rows, name) {
  const quote = (value) => {
    const text = String(value ?? '')
    const safe = typeof value === 'string' && /^[=+@\t\r\n-]/.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const lines = rows.map((row) => row.map(quote).join(';')).join('\r\n')
  download(new Blob(['\uFEFF', lines], { type: 'text/csv;charset=utf-8' }), name + '.csv')
}

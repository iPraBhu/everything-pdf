export function getNUpCell(position: number, rows: number, cols: number, columnFirst: boolean, startPosition: string) {
  const col = columnFirst ? Math.floor(position / rows) : position % cols
  const row = columnFirst ? position % rows : Math.floor(position / cols)
  return {
    col: startPosition.includes('right') ? cols - 1 - col : col,
    row: startPosition.includes('bottom') ? rows - 1 - row : row
  }
}

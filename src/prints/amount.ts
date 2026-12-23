// Compensated sums preserve fractional sizes in high-count bars.
export class Amount {
  value = 0
  private correction = 0
  add(n: number) {
    const next = n - this.correction
    const total = this.value + next
    this.correction = total - this.value - next
    this.value = total
    return total
  }
}

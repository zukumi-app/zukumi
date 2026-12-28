/** The numbers from zero on, as many as given. None for zero or less. */
export function range(count: number): number[] {
  const numbers: number[] = [];
  for (let number = 0; number < Math.trunc(count); number += 1) numbers.push(number);
  return numbers;
}

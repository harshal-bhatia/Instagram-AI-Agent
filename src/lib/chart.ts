export function axisTicks(max: number): [number, number, number] {
  const step = [1, 2, 5]
    .flatMap((n) => [0, 1, 2, 3, 4, 5, 6].map((p) => n * 10 ** p))
    .sort((a, b) => a - b)
    .find((n) => n * 2 >= max)!;
  return [0, step, step * 2];
}

export const directions = [[0,-1],[1,0],[0,1],[-1,0]];

export function difficultyFor(steps) {
  if (steps <= 18) return 'EASY';
  if (steps <= 26) return 'MED';
  return 'HARD';
}

export function createMaze(cols, rows, seed) {
  const walls = Array(cols * rows).fill(15);
  function pick(items) {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return items[Math.floor(seed / 4294967296 * items.length)];
  }
  const edgeRows = [0, Math.floor(rows / 2), rows - 1];
  const start = pick(edgeRows) * cols;
  const finish = pick(edgeRows) * cols + cols - 1;
  const seen = new Set([start]);
  const stack = [start];
  function carve(cell, dir, next) {
    walls[cell] &= ~(1 << dir);
    walls[next] &= ~(1 << ((dir + 2) % 4));
    seen.add(next);
    stack.push(next);
  }

  // Compose two matching six-note phrases before growing the rest of the maze.
  // Each phrase advances right, leaving room for a different ending.
  if (cols >= 8 && rows >= 7) {
    const away = start / cols < rows / 2 ? 2 : 0;
    const back = (away + 2) % 4;
    const phrase = pick([
      [away, away, 1, back, back, 1],
      [1, away, away, 1, back, back],
      [away, 1, back, 1, away, 1],
      [1, away, 1, back, 1, away],
    ]);
    const path = [start];
    for (const dir of [...phrase, ...phrase]) {
      const [dx, dy] = directions[dir];
      path.push(path.at(-1) + dx + dy * cols);
    }
    for (let i = 1; i < path.length; i++) {
      carve(path[i-1], phrase[(i-1) % phrase.length], path[i]);
    }
  }
  let solution = [start];
  while (stack.length) {
    const cell = stack.at(-1);
    const options = [];
    directions.forEach(([dx,dy], dir) => {
      const x = cell % cols + dx, y = Math.floor(cell / cols) + dy;
      const next = y * cols + x;
      if (x >= 0 && x < cols && y >= 0 && y < rows && !seen.has(next)) options.push([dir,next]);
    });
    if (!options.length) { stack.pop(); continue; }
    const [dir,next] = pick(options);
    carve(cell, dir, next);
    // On first reaching the flag, the stack holds the entire solution path.
    if (next === finish) solution = stack.slice();
  }
  const middle = Math.floor(solution.length / 2);
  // Measure walking distance through open passages, including nearby branches.
  const midpoint = solution[middle];
  const route = new Set(solution);
  const visited = new Set([midpoint]);
  const candidates = [];
  let frontier = [midpoint];
  for (let distance = 1; distance <= 3; distance++) {
    const next = [];
    for (const cell of frontier) {
      directions.forEach(([dx, dy], dir) => {
        if (walls[cell] & (1 << dir)) return;
        const neighbor = cell + dx + dy * cols;
        if (visited.has(neighbor) || neighbor === finish) return;
        visited.add(neighbor);
        next.push(neighbor);
        if (!route.has(neighbor)) candidates.push(neighbor);
      });
    }
    frontier = next;
  }
  const eyeCell = candidates.length ? pick(candidates) : midpoint;
  return {cols, rows, walls, start, finish, solution, eyeCell};
}

// Stop at the flag because entering it immediately ends the game.
export function chestSites({walls,cols,start,finish,eyeCell}){
  const seen=new Set([start]), sites=[];
  for(const cell of seen){
    let exits=0;
    directions.forEach(([dx,dy],dir)=>{
      if(walls[cell] & (1<<dir)) return;
      exits++;
      const next=cell+dx+dy*cols;
      if(next!==finish) seen.add(next);
    });
    if(exits===1 && cell!==start && cell!==eyeCell) sites.push(cell);
  }
  return sites;
}

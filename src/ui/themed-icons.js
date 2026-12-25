// The existing autumn drawings stay in playful-icons.js. A skin supplies
// real shapes for the tool finish, grip and fastener as well as a palette.
// The coordinates below share the original 64-unit icon drawing space.
const instrumentSkins = {
  //             outline    enamel    trim       accent     glass      paper
  spring:     ['#30593a', '#8cc967', '#ffbd53', '#f38ca5', '#96dfbf', '#fffdeb'],
  summer:     ['#244c68', '#33c6d9', '#ffcf51', '#ff7555', '#a8ebee', '#fff8db'],
  winter:     ['#335087', '#79b5f2', '#d2f7ff', '#be99ec', '#8de8eb', '#ffffff'],
  mechanical: ['#142e3b', '#a8bccc', '#ffb452', '#ec7851', '#52ebe6', '#f1f8fe'],
  space:      ['#191c52', '#a59aff', '#ffcd59', '#ff8cb4', '#61e6fc', '#f4f3ff'],
  ocean:      ['#155571', '#45c6b0', '#ffcd8b', '#ff8f81', '#93e4fb', '#f7ffff'],
  candy:      ['#783957', '#ff96bd', '#ffce80', '#f25f79', '#88e0cc', '#fff9e8'],
  academy:    ['#442964', '#a485ee', '#ffc452', '#f680ae', '#67d6da', '#fff7de'],
};

function instrumentArt(theme) {
  const [ink, body, trim, accent, glass, paper] = instrumentSkins[theme];
  const path = (d, fill, stroke = ink, width = 2.5) =>
    `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
  const line = (d, color = ink, width = 2.5) => path(d, 'none', color, width);
  const flat = (d, color) => path(d, color, 'none');
  const disc = (x, y, r, color, stroke = ink) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="${stroke}"/>`;
  const group = (transform, art) => `<g transform="${transform}">${art}</g>`;
  const tilt = (art, angle = 40) => group(`rotate(${angle} 32 32)`, art);
  const star = 'M0-12 3-4 12-1 4 3 0 12-4 3-12-1-3-4Z';

  // Matching fastener, pen grip, and barrel tip. Each set has an actual
  // profile so its silhouettes still differ when seen in monochrome.
  function fittings() {
    switch (theme) {
      case 'spring': return [
        path('M-4-5C-3-16 7-14 5-5 16-9 16 4 7 3 13 13 0 16 0 7-7 17-15 7-7 2-17 1-13-10-4-5Z', accent) + disc(0,0,4,trim),
        path('M-9-5Q2-5 2 6Q-8 7-9-5ZM8-7Q10 1 1 4Q0-6 8-7Z',glass),
        path('M23 14Q23 3 35 0L42 1Q44 15 33 16Z', body) + line('M30 13 38 5',paper),
      ];
      case 'summer': return [
        line('M0-13v5M9-9 6-6M13 0H8M9 9 6 6M0 13V8M-9 9-6 6M-13 0H-8M-9-9-6-6', accent, 4) + disc(0,0,7,trim) + line('M-4-2-2-4',paper),
        path('M-9-7H9V7H-9Z',paper) + flat('M-8-6H0L-4 6H-8ZM5-6H8V6H1Z',accent),
        path('M19 11Q32-8 45 11L39 15 32 12 25 15Z',trim) + flat('M27 12Q29 5 32 3L37 12 32 10Z',accent),
      ];
      case 'winter': return [
        line('M0-12V12M-11-6 11 6M-11 6 11-6',ink,5) + line('M0-12V12M-11-6 11 6M-11 6 11-6',paper,2.4) + path('M0-7 6-3V3L0 7-6 3V-3Z',glass) + disc(0,0,2.4,paper,'none'),
        path('M-9-5-4-2 0-7 4-2 9-5 7 3 0 7-7 3Z',trim) + line('M-3-2 0 2 3-2',body,2),
        path('M22 8 32-1 42 8 39 15H25Z',glass) + flat('M24 9 32 1 29 11Z',paper),
      ];
      case 'mechanical': return [
        path('M-4-13H4L5-8 10-9 14-2 9 1 12 7 5 11 1 8-3 13-10 9-8 3-14 0-11-7-6-6Z',trim) + disc(0,0,5,ink) + disc(0,0,2.5,glass,'none'),
        path('M-10-6H10V6H-10Z',trim) + flat('M-10 5-5-5H0L-5 5ZM1 5 6-5H10L6 5Z',ink),
        path('M21 5H43V15H21Z',body) + path('M26 5V0H38V5Z',glass) + line('M27 7V11M32 7V11M37 7V11'),
      ];
      case 'space': return [
        disc(0,0,10,accent) + line('M-8 0C-22 11-6 7 2 3S21-9 8-6',trim,3.8) + disc(-3,-4,2,paper,'none'),
        path('M-10-6-5-4H5L10-6V6L5 4H-5L-10 6Z',ink) + line('M-6 0H6',glass,4),
        path('M19 16 24 6 32-1 40 6 45 16Z',accent) + disc(32,8,4,glass),
      ];
      case 'ocean': return [
        path('M-6 9Q-19-3-9-7Q-5-12 0-10Q6-12 9-7Q19-3 6 9Z',accent) + line('M-6-4-2 6M6-4 2 6M0-7V4',paper,2) + disc(0,8,4,paper),
        path('M-10-2Q-4-11 2-4Q8 1 10-5V3Q5 9-1 4Q-4 1-10 7Z',glass) + line('M-6-3Q-3-5-1-2',paper),
        path('M22 13Q28 4 22 0Q29-1 33 6Q37-1 44 0Q36 5 42 13Z',body) + line('M33 8V13'),
      ];
      case 'candy': return [
        disc(0,0,12,paper) + flat('M0 0Q-7-4-3-11L3-11Q-2-6 0 0Q3-7 11-4L11 3Q7-3 0 0Q7 5 3 11H-3Q2 6 0 0Q-4 6-11 4V-3Q-5 2 0 0',accent),
        path('M-9-6H9V1Q9 8 5 6Q2 5 1 1Q-2 8-5 3Q-9 5-9 1Z',paper) + line('M-5-2-3 0M3-2 5-3',accent,2),
        path('M24 14 18 2 27 4 32-1 37 4 46 2 40 14Z',glass) + line('M27 5 30 12M37 5 34 12'),
      ];
      case 'academy': return [
        path(star,trim) + path('M0-6 4 0 0 6-4 0Z',glass,ink,1.5),
        path('M-10-5-4-2 0-8 4-2 10-5 8 3 0 7-8 3Z',trim) + path('M0-4 3 0 0 4-3 0Z',glass,ink,1.5),
        path('M21 8 32-1 43 8 38 15H26Z',accent) + flat('M24 8 32 1 29 9Z',paper) + line('M24 9H40',ink,1.6),
      ];
    }
  }

  const [seal, band, tip] = fittings();
  const stamp = (x,y,scale=1) => group(`translate(${x} ${y}) scale(${scale})`,seal);
  const grip = (x,y,scale=1) => group(`translate(${x} ${y}) scale(${scale})`,band);
  const smile = (x,y) => group(`translate(${x} ${y})`,
    disc(-6,0,2,ink) + disc(6,0,2,ink) + line('M-4 5Q0 10 4 5',ink,2));
  const sparkle = (x,y,r) => group(`translate(${x} ${y}) scale(${r/12})`,flat(star,trim));
  const nib = path('M23 45 32 65 41 45Z',paper) + flat('M27 55H37L32 65Z',ink);
  const barrel = path('M23 46V11H41V46Z',body)
    + line('M28 18V40',paper,2.3) + tip + grip(32,16);
  const handle = path('M26 40 25 9H39L38 40Z',body)
    + line('M29 12V34',paper,2) + group('translate(8 2) scale(.75)',tip) + grip(32,13,.83);
  const sparks = sparkle(11,14,7) + sparkle(55,49,6);
  const rainbow = line('M6 45A26 26 0 0 1 58 45','#f06a82',6) + line('M12 45A20 20 0 0 1 52 45','#ffbd4e',6)
    + line('M18 45A14 14 0 0 1 46 45','#72c189',6) + line('M24 45A8 8 0 0 1 40 45','#709ce9',6);
  const paperSheet = path('M9 54V11Q9 5 15 5H42L55 18V54Q55 60 49 60H15Q9 60 9 54Z',paper)
    + path('M42 5V18H55Z',trim) + line('M16 15V49',body,4);
  const frame = path('M5 48V15Q5 8 12 8H52Q59 8 59 15V48Q59 55 52 55H12Q5 55 5 48Z',body)
    + path('M11 14H53V49H11Z',paper);
  const arrow = path('M24 7 3 27 24 45V33Q48 29 46 56Q71 20 24 19Z',body)
    + line('M21 16 10 27 17 33',paper,3) + line('M36 24Q49 26 51 36',trim,3.5);
  const wand = path('M6 54 38 22 46 30 14 62Z',body) + line('M13 52 33 32',trim,3);
  const wandStar = path('M42 2 48 15 63 18 52 29 54 43 41 36 27 42 30 27 20 16 35 15Z',trim);
  const paperPlus = disc(46,45,16,glass) + line('M38 45H54M46 37V53',ink,4);
  // The magic bag keeps its waist and emblem, while its silhouette changes
  // from petals and seashells to a metal case or a drawstring spell pouch.
  const bag = {
    spring: 'M20 20Q-3 20 10 43Q-3 58 22 57Q31 67 42 57Q67 58 54 43Q67 20 44 20Z',
    summer: 'M18 20 5 31 12 56Q32 65 52 56L59 31 46 20Z',
    winter: 'M18 20Q14 29 6 36L9 50 23 61 41 61 55 50 58 36Q50 29 46 20Z',
    mechanical: 'M17 20 5 29V53L13 60H51L59 53V29L47 20Z',
    space: 'M20 20Q2 33 11 43L3 55 15 54Q31 66 49 54L61 55 53 43Q62 33 44 20Z',
    ocean: 'M19 20Q-1 35 9 44Q6 58 20 55Q32 70 44 55Q58 58 55 44Q65 35 45 20Z',
    candy: 'M20 20C-2 23 2 60 17 58Q32 63 46 58C62 60 66 23 44 20Z',
    academy: 'M20 20Q20 29 7 39Q-2 55 19 58L32 62 45 58Q66 55 57 39Q44 29 44 20Z',
  }[theme];
  const bucket = tilt(path('M11 22V20Q11 4 27 4T43 20V22', 'none')
    + path('M5 23H49L44 51Q43 58 27 58T10 51Z',body)
    + path('M5 23C5 12 49 12 49 23S5 34 5 23Z',paper)
    + flat('M10 25Q27 18 44 25Q27 33 10 25',trim)
    + stamp(27,43,.86),-22)
    + path('M49 22Q64 37 61 46C59 54 47 53 47 46Q47 42 49 22Z',trim)
    + line('M56 40V45',paper);
  const glyphs = {
    pencil: tilt(barrel + nib + line('M35 26V43',ink,2.1)),
    marker: tilt(path('M20 6H44V47L38 52H26L20 47Z',glass) + path('M25 51H39V59L25 64Z',ink)
      + line('M25 14V40',paper,3) + path('M20 6H44V17H20Z',body) + grip(32,37,1.18)),
    crayon: tilt(path('M21 5H43V46L36 61H28L21 46Z',accent) + path('M21 12H43V43H21Z',body)
      + line('M23 20H41M23 37H41',paper) + stamp(32,28,.76)),
    chalk: tilt(path('M20 13C20 4 44 4 44 13V53C44 62 20 62 20 53Z',glass)
      + path('M20 53C20 45 44 45 44 53S20 61 20 53Z',paper) + line('M25 16V42',paper,3) + grip(32,18,1.2))
      + line('M28 58H29M35 61H38',body,4),
    watercolor: tilt(handle + path('M24 31H40V42H24Z',trim)
      + path('M25 42C16 50 31 54 22 64Q49 59 39 42Z',glass) + line('M33 47Q37 52 31 56',paper)),
    brush: tilt(handle + path('M11 30H53V43H11Z',trim)
      + path('M12 43H52V60H37L33 52 31 60H12Z',paper)
      + flat('M14 54Q19 48 24 52L29 54V59H14ZM38 53Q44 47 51 51V59H38Z',accent)
      + line('M20 43V50M27 43V47M44 43V51') + disc(18,36,2,ink) + disc(46,36,2,ink),20),
    spray: path('M22 18V8H38V18Z',trim) + path('M12 27Q12 17 30 17T48 27V55Q48 61 42 61H18Q12 61 12 55Z',glass)
      + path('M12 28H48V53H12Z',body) + smile(30,38) + line('M44 9 54 4M46 14H60M49 19 58 23',accent,4),
    tube: tilt(path('M10 5H54L49 42 39 50H25L15 42Z',paper)
      + path('M9 5H55V13H9ZM23 50H41V61H23Z',trim) + path('M13 18H51L49 39H15Z',accent) + smile(32,26),9),
    effect: wand + wandStar + stamp(42,23,.85) + sparks,
    rainbow: rainbow + stamp(12,46,.86) + stamp(53,46,.86) + sparkle(32,7,6),
    duotone: line('M10 46Q31 5 54 40',ink,19) + line('M10 46Q31 5 54 40','#ef7e80',14)
      + line('M10 47Q30 18 54 42','#9870d2',7) + stamp(52,42,.95) + sparkle(11,14,7),
    'pixel-pen': path('M6 58V42H13V35H20V28H27V21H34V14H41V7H51V14H58V24H51V31H44V38H37V45H30V52H23V58Z',body)
      + path('M6 58V42H15V49H23V58Z',paper) + path('M34 14H41V7H51V14H58V24H51V31H44V24H34Z',accent)
      + flat('M6 51H13V58H6Z',ink) + flat('M27 27H34V34H27ZM20 34H27V41H20Z',trim),
  };

  Object.assign(glyphs, {
    eraser: tilt(path('M12 52V14Q12 7 19 7H45Q52 7 52 14V52Q52 59 45 59H19Q12 59 12 52Z',accent)
      + path('M12 19H52V44H12Z',paper) + line('M18 22V41M46 22V41',body,4) + smile(32,29))
      + line('M38 60H55',ink,3),
    stamp: path('M20 21 13 6 24 10 32 4 41 10 51 6 45 21Z',accent)
      + path(bag,body) + line('M17 34 13 40',paper,3)
      + line('M23 18Q38 25 51 19T58 28',ink,4) + line('M18 19H46',trim,5) + stamp(32,41,1.24),
    fill: bucket,
    picker: tilt(path('M22 18Q18 2 32 2T42 18L38 25H26Z',body)
      + path('M25 25H39V51L35 59H29L25 51Z',paper)
      + flat('M27 37H37V51L34 57H30L27 51Z',glass)
      + path('M17 22H47V29H17Z',trim) + grip(32,13) + disc(32,63,3,accent)),
    line: path('M5 8H40V43H5Z',body) + path('M31 19 55 59H7Z',trim) + disc(46,24,14,glass) + line('M38 21Q40 16 45 16',paper,3),
    text: path('M4 8H60V27H51L47 20H39V49L46 52V59H18V52L25 49V20H17L13 27H4Z',body)
      + line('M11 14H53',paper,3) + grip(32,33,.88),
    select: '<g stroke-dasharray="6 5">' + path('M6 8H49V47H6Z',paper,ink,3.3) + '</g>'
      + path('M25 20 56 41 46 44 55 56 47 62 38 49 30 55Z',body) + flat('M30 28 44 38 32 41Z',trim),
    magic: wand + group('translate(43 22) scale(1.7)',path(star,glass,ink,1.7)) + stamp(43,22,.88) + sparks,
    move: path('M32 2 45 15H38V26H49V19L62 32 49 45V38H38V49H45L32 62 19 49H26V38H15V45L2 32 15 19V26H26V15H19Z',glass) + disc(32,32,5,paper),
    warp: path('M6 12C26-7 38 35 58 13V53C38 74 26 32 6 52Z',glass)
      + line('M22 10V47M42 20V57M6 32C24 13 40 56 58 33'),
    'board-filter': disc(32,32,28,body) + disc(32,32,20,paper)
      + path('M16 37Q8 22 32 13L46 25 36 42Z',glass) + stamp(33,31,1.1) + disc(48,13,4,trim),
    clone: path('M23 41C30 28 16 28 16 16C16-1 48-1 48 16C48 28 34 28 41 41Z',body)
      + path('M7 54 14 39H50L57 54Z',trim) + line('M10 60H54',accent,4) + stamp(32,16,.91),
    fractal: line('M31 60V19M31 52 9 31M31 43 52 23M20 41 7 39M20 41 18 24M42 32 56 33M42 32 41 18M31 28 17 10M31 27 48 9',ink,5.7)
      + line('M31 59V19M31 52 9 31M31 43 52 23M31 28 17 10M31 27 48 9',body,2.7)
      + stamp(17,11,.72) + stamp(48,10,.72) + stamp(10,32,.64) + stamp(53,26,.64),
    scratch: frame + line('M15 22 24 18 16 37 39 18 24 44',glass,5)
      + tilt(path('M28 0H39V42L33 52 28 42Z',body) + grip(33,10,.68)),
    butterfly: path('M32 28C-6-21-5 34 17 36 0 42 13 75 32 47 52 75 65 42 47 36 69 34 70-21 32 28Z',body)
      + stamp(16,23,.81) + stamp(48,23,.81) + disc(21,46,5,accent) + disc(43,46,5,accent)
      + path('M28 28Q32 24 36 28Q39 60 32 55Q25 60 28 28Z',trim)
      + line('M32 25Q32 14 26 12M32 25Q32 14 38 12') + disc(32,25,5,trim),
    pixel: path('M7 7H30V30H7Z',trim) + path('M34 7H57V30H34Z',body) + path('M7 34H30V57H7Z',glass)
      + path('M34 34H57V57H34Z',accent) + stamp(46,18,.78),
  });

  Object.assign(glyphs, {
    theme: stamp(32,32,2.03) + sparkle(8,10,6) + sparkle(53,53,7),
    'new-paper': paperSheet + line('M23 25H44M23 33H33',body) + paperPlus,
    paper: paperSheet + stamp(35,34,1.1),
    undo: arrow,
    redo: group('translate(64 0) scale(-1 1)',arrow),
    folder: path('M6 53V11H25L32 19H56V53Z',body)
      + path('M12 25 47 15 52 33 12 40Z',paper)
      + path('M5 56 12 28H61L54 56Z',trim) + smile(33,38),
    save: path('M7 58V6H47L57 16V58Z',body) + path('M16 6H42V23H16ZM16 34H48V58H16Z',paper)
      + path('M32 6H40V19H32Z',ink) + line('M22 42H42M22 49H36',body,3),
    more: line('M21 19V9H43V19',ink,5)
      + path('M6 20Q6 16 12 16H52Q58 16 58 20V53Q58 57 53 57H11Q6 57 6 53Z',body)
      + path('M5 24H59V35H5Z',trim) + line('M14 41V49M50 41V49',paper,3) + stamp(32,34,1.16),
    layers: path('M3 43 32 25 61 43 32 61Z',body) + path('M3 33 32 15 61 33 32 51Z',trim)
      + path('M3 21 32 4 61 21 32 39Z',paper) + stamp(32,21,.94),
    palette: path('M5 32C5-2 53-4 60 27C65 51 40 31 39 48C38 67 5 64 5 32Z',paper)
      + disc(17,23,6,accent) + disc(32,15,6,body) + disc(49,23,6,glass) + disc(17,41,6,trim) + disc(31,35,5,ink),
    forest: path('M6 59Q16 49 26 54V35H38V54Q47 48 58 59Z',trim)
      + path('M12 45C-5 39 6 18 14 19 19-1 44-1 50 19 66 19 67 52 44 45Q32 52 20 45Z',body)
      + smile(31,24) + disc(14,32,3,paper,'none') + disc(47,20,3,paper,'none'),
    recent: disc(32,32,27,body) + disc(32,32,21,paper) + line('M32 18V32L44 39',ink,4)
      + disc(32,32,3.6,trim) + stamp(12,14,.77),
    image: frame + path('M11 44 24 29 34 40 41 34 53 44V49H11Z',glass) + stamp(40,25,.75),
    music: line('M26 44V15L54 7V38M26 23 54 15',ink,5)
      + disc(17,47,10,body) + disc(45,40,10,glass) + stamp(16,12,.87),
    language: disc(32,32,26,glass) + line('M6 32H58M12 16H52M12 48H52M32 6C17 8 17 56 32 58C47 56 47 8 32 6Z')
      + stamp(48,47,1.1),
    download: path('M24 5H40V29H53L32 52 11 29H24Z',body) + line('M7 46V59H57V46',ink,4) + grip(32,18),
    display: frame + line('M32 55V61M20 61H44',ink,4) + stamp(32,31,1.16),
    play: disc(32,32,27,body) + path('M25 17 47 32 25 47Z',paper) + sparkle(51,11,8),
    stop: disc(32,32,27,accent) + path('M20 20H44V44H20Z',paper) + sparkle(51,11,8),
    friend: path('M9 29 7 6 24 15Q32 12 40 15L57 6 55 29C74 72-10 72 9 29Z',body)
      + disc(32,40,16,paper) + group('translate(32 34) scale(1.48)',smile(0,0))
      + line('M19 38 4 34M19 44 5 46M45 38 60 34M45 44 59 46') + stamp(47,15,.71),
    cut: path('M16 44 49 4Q51 11 37 34L50 44 43 48 32 37 20 48Z',paper)
      + line('M14 7 33 32',ink,4) + disc(32,33,4,trim)
      + disc(15,49,11,body) + disc(15,49,5,paper) + disc(49,49,11,accent) + disc(49,49,5,paper),
    copy: path('M6 4H43V48H6Z',body) + path('M20 16H57V60H20Z',paper)
      + line('M28 27H49M28 36H49M28 45H42',body,3),
    paste: path('M9 12H55V60H9Z',body) + path('M15 20H49V54H15Z',paper)
      + path('M20 7H44V20H20Z',trim) + line('M21 36 29 44 43 29',ink,4),
    rotate: line('M10 26A23 23 0 1 1 10 43',ink,6)
      + path('M3 9 4 30 25 26Z',trim) + tilt(path('M21 22H43V44H21Z',body),18),
    'mirror-x': path('M5 8H59V56H5Z',paper) + path('M10 32 24 21V43ZM54 32 40 21V43Z',body) + line('M32 5V59',ink,4),
    'mirror-y': path('M5 8H59V56H5Z',paper) + path('M32 12 20 25H44ZM32 52 20 39H44Z',body) + line('M4 32H60',ink,4),
    grow: disc(26,27,22,body) + smile(26,24) + paperPlus,
    shrink: disc(26,27,17,glass) + smile(26,24) + disc(46,45,16,accent) + line('M38 45H54',ink,4),
    'reset-settings': '<g data-reset-symbol="sliders">' + path('M6 6H58V58H6Z',paper)
      + line('M14 18H50M14 32H50M14 46H50',ink,3)
      + disc(23,18,5,body) + disc(41,32,5,accent) + disc(23,46,5,trim) + '</g>',
  });

  if (theme === 'academy') {
    // A curling wizard hat, potion atomizer and bound spellbook are the
    // academy's three characteristic objects. Keep the plus and spray clear.
    glyphs.theme = path('M13 47Q20 6 54 6L41 17 51 47Z',body)
      + path('M4 46Q25 37 58 45Q68 57 31 58Q1 56 4 46Z',body)
      + path('M15 34Q31 30 47 33L50 43Q29 40 13 45Z',trim) + stamp(31,37,.9)
      + sparkle(10,12,8) + sparkle(54,24,7);
    glyphs.spray = path('M20 22 20 8H38V15H32V22',trim)
      + path('M18 21H36V29C62 48 42 62 28 62C10 62-7 47 18 29Z',paper)
      + flat('M10 41Q17 36 26 41T44 41C51 66 2 65 10 41Z',glass)
      + line('M15 23H39',ink,5) + line('M15 23H39',trim,3) + smile(27,48)
      + disc(47,9,3,accent) + disc(57,4,2,body) + disc(58,17,3,trim);
    glyphs.paper = path('M5 11Q16 3 32 12Q47 3 59 11V54Q45 50 32 58Q20 50 5 54Z',body)
      + path('M9 8Q20 4 32 11Q45 4 55 8V48Q44 46 32 53Q22 46 9 48Z',paper)
      + line('M32 12V52M15 18H26M15 27H26M15 36H22') + stamp(44,27,.88);
    glyphs['new-paper'] = glyphs.paper + paperPlus;
  }
  return {ink, glyphs};
}

// The app creates many repeated controls. Cache the active skin only, and
// regenerate it when the theme changes instead of keeping eight hidden sets.
let activeInstrumentTheme;
let activeInstruments;
export function themedIconArt(name, theme) {
  if (!Object.hasOwn(instrumentSkins, theme)) return null;
  if (activeInstrumentTheme !== theme) {
    activeInstruments = instrumentArt(theme);
    activeInstrumentTheme = theme;
  }
  const {ink, glyphs} = activeInstruments;
  if (!Object.hasOwn(glyphs, name)) return null;
  return `<g transform="translate(2 1)" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">${glyphs[name]}</g>`;
}

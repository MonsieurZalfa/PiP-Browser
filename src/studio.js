const studio = {
  icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('class', 'icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', 'studio-icons.svg#' + name);
    icon.append(use);
    return icon;
  },
  applyAccent(accent) {
    if (accent?.color) document.documentElement.style.setProperty('--accent', accent.color);
  },
  showOpacity(input, output, value) {
    input.value = value;
    input.style.setProperty('--progress', ((value - 20) / 80 * 100) + '%');
    output.textContent = value + ' %';
    input.setAttribute('aria-valuetext', output.textContent);
  },
  ratioLabel(ratio = 16 / 9) {
    const common = [[16, 9], [9, 16], [4, 3], [3, 4], [1, 1], [16, 10], [10, 16], [21, 9], [9, 21], [2, 1], [1, 2]];
    const match = common.find(([width, height]) => Math.abs(width / height - ratio) < .01);
    return match ? match.join(':') : new Intl.NumberFormat('fr', { maximumFractionDigits: 2 }).format(ratio) + ':1';
  },
};

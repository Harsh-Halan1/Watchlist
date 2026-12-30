// CSS dimensions and pixel ratios used by installed iOS web apps.
export const splashDevices = [
  [320, 568, 2], [375, 667, 2], [414, 736, 3], [375, 812, 3],
  [414, 896, 2], [414, 896, 3], [390, 844, 3], [393, 852, 3],
  [428, 926, 3], [430, 932, 3], [402, 874, 3], [440, 956, 3],
  [768, 1024, 2], [820, 1180, 2], [834, 1194, 2], [1024, 1366, 2],
];

export function splashImages() {
  return splashDevices.flatMap(([width, height, ratio]) =>
    ['portrait', 'landscape'].map(orientation => {
      const landscape = orientation === 'landscape';
      const w = landscape ? height : width;
      const h = landscape ? width : height;
      const condition = (x, y) => '(device-width: ' + x + 'px) and (device-height: ' + y +
        'px) and (-webkit-device-pixel-ratio: ' + ratio + ') and (orientation: ' + orientation + ')';
      return {
        width: w * ratio, height: h * ratio, ratio,
        href: '/splash/start-' + width + 'x' + height + '-' + ratio + 'x-' + orientation + '.png',
        media: landscape ? condition(width, height) + ', ' + condition(height, width) : condition(width, height),
      };
    }));
}

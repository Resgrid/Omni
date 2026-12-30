import fs from 'fs';
import path from 'path';
import ts from 'typescript';

// The colour, touch and accessibility rules of docs/subsystems/design-system.md that a type check cannot see. The dark
// ramps are the light ones reversed, so a colour typed in by hand is right in one mode at most. Each exception is listed
// by file with its reason; a file that no longer needs its entry must drop it.
const PACKAGES = path.resolve(__dirname, '../../..');
const ROOTS = ['features/src', 'navigation/src', 'app-shell/src'];

type Element = ts.JsxOpeningLikeElement;

type Exceptions = Record<string, string>;

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);

    return entry.name.endsWith('.tsx') ? [full] : [];
  });

const attribute = (element: Element, name: string): ts.JsxAttribute | undefined =>
  element.attributes.properties.find((property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name);

const attributeText = (element: Element, name: string): string => attribute(element, name)?.initializer?.getText() ?? '';

const elementsOf = (node: ts.Node): Element[] => {
  const found: Element[] = [];

  const visit = (child: ts.Node) => {
    if (ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) found.push(child);

    ts.forEachChild(child, visit);
  };

  visit(node);

  return found;
};

const parse = (name: string, text: string): ts.SourceFile => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const FILES = ROOTS.flatMap((root) => sourceFiles(path.join(PACKAGES, root))).map((file) => parse(path.relative(PACKAGES, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')));

/** `file:line` of every element a rule rejects, outside its exceptions; and the exceptions that nothing needs. */
const check = (rejects: (element: Element) => boolean, exceptions: Exceptions = {}) => {
  const used = new Set<string>();

  const offenders = FILES.flatMap((file) => {
    const rejected = elementsOf(file).filter(rejects);

    if (rejected.length > 0 && file.fileName in exceptions) {
      used.add(file.fileName);

      return [];
    }

    return rejected.map((element) => `${file.fileName}:${file.getLineAndCharacterOfPosition(element.getStart()).line + 1}`);
  });

  return { offenders, unused: Object.keys(exceptions).filter((name) => !used.has(name)) };
};

const CLEAN = { offenders: [], unused: [] };

const only = (code: string): Element => elementsOf(parse('sample.tsx', code))[0];

const colorsSpinner = (element: Element): boolean => element.tagName.getText() === 'ButtonSpinner' && attribute(element, 'color') !== undefined;

/** Greys and blues that disappear on one of the two backgrounds: a `ThemeColors` value goes there. */
const LOW_CONTRAST = /#(?:9ca3af|6b7280|4b5563|374151|1d4ed8|2563eb)\b/i;

const usesLowContrastIcon = (element: Element): boolean => LOW_CONTRAST.test(attributeText(element, 'color'));

const WHITE = /['"]#(?:fff|ffffff)['"]/i;
const FILLED_CONTROLS = new Set(['Button', 'Fab', 'ActionButton']);

const isWhiteOnFill = (element: Element): boolean => {
  if (!WHITE.test(attributeText(element, 'color'))) return false;

  for (let node: ts.Node = element.parent; node; node = node.parent) {
    if (!ts.isJsxElement(node)) continue;

    if (FILLED_CONTROLS.has(node.openingElement.tagName.getText()) || /\bbg-(?:primary|error|success|warning|info)-[5-9]00\b/.test(attributeText(node.openingElement, 'className'))) return true;
  }

  return false;
};

const usesPaleStatusText = (element: Element): boolean => /\btext-(?:warning|info)-600\b/.test(attributeText(element, 'className'));

/** Grey text lighter than the muted tone: typography-400 is 2.8:1 on a white card, 300 less. Icons and placeholders keep their own rules. */
const isTooFaintText = (element: Element): boolean => ['Text', 'Heading'].includes(element.tagName.getText()) && /\btext-typography-(?:200|300|400)\b/.test(attributeText(element, 'className'));

/** Info text on its pastel fill: the 700 tone is 4.15:1 there, 800 is over 4.5:1. */
const isPaleTextOnInfo = (element: Element): boolean => /\btext-info-700\b/.test(attributeText(element, 'className')) && /\bbg-info-50\b/.test(enclosingClassName(element));

/** The class names of the nearest element around this one. */
const enclosingClassName = (element: Element): string => {
  for (let node: ts.Node = element.parent; node; node = node.parent) {
    if (ts.isJsxElement(node) && node.openingElement !== element) return attributeText(node.openingElement, 'className');
  }

  return '';
};

/** A calendar day without the zone that decides which day is today (the department's, which can be a day ahead of the device). */
const isDateFieldWithoutZone = (element: Element) => element.tagName.getText() === 'DateTimeField' && !attributeText(element, 'mode').includes('time') && attribute(element, 'timeZone') === undefined;

const isUnnamedSwitch = (element: Element): boolean => element.tagName.getText() === 'Switch' && !attribute(element, 'accessibilityLabel');

/** A pill about 26 to 34 tall: small vertical padding, a full radius, and no minimum height. */
const isSmallChip = (element: Element): boolean => {
  const className = attributeText(element, 'className');

  return element.tagName.getText() === 'Pressable' && /\brounded-full\b/.test(className) && /\bpy-(?:0\.5|1|1\.5|2)\b/.test(className) && !/\bmin-h-/.test(className);
};

/** A search box written out by hand without the magnifier every other one has. */
const isBareSearchField = (element: Element): boolean => {
  if (element.tagName.getText() !== 'InputField' || !/search/i.test(attributeText(element, 'placeholder'))) return false;

  return !/\bas=\{Search\}/.test(element.parent.getText()) && !/\bas=\{Search\}/.test(element.parent.parent.getText());
};

const isSmallChipWithoutSlop = (element: Element): boolean => isSmallChip(element) && !attribute(element, 'hitSlop');

describe('design rules', () => {
  it('leaves a button spinner its own colour, which follows the button’s text', () => {
    expect(
      check(colorsSpinner, {
        'features/src/staffing/components/staffing-buttons.tsx': 'the button is filled with the department’s own colour',
      })
    ).toEqual(CLEAN);
  });

  it('takes grey and blue icon colours from the theme', () => {
    expect(
      check(usesLowContrastIcon, {
        'features/src/custom-maps/screens/maps-home.tsx': 'marks the kind of map, blue beside the indoor maps’ purple (3:1 on both backgrounds)',
        'features/src/custom-maps/screens/maps-search.tsx': 'marks the kind of map, blue beside the indoor maps’ purple (3:1 on both backgrounds)',
        'features/src/pois/components/destination-board-parts.tsx': 'on the place’s own colour, or the light grey used without one',
        'features/src/pois/components/poi-card.tsx': 'on the place’s own colour, or the light grey used without one',
        'features/src/unit-routes/screens/route-poi.tsx': 'on the place’s own colour, or the light grey used without one',
      })
    ).toEqual(CLEAN);
  });

  it('draws an icon on a filled control in textInverse, which is dark in dark mode', () => {
    expect(check(isWhiteOnFill, {})).toEqual(CLEAN);
  });

  it('writes warning and info text in the 700 tone', () => {
    expect(check(usesPaleStatusText)).toEqual(CLEAN);
  });

  it('writes muted text in typography-500 or darker', () => {
    expect(check(isTooFaintText)).toEqual(CLEAN);
  });

  it('writes info text on its pastel fill in the 800 tone', () => {
    expect(check(isPaleTextOnInfo)).toEqual(CLEAN);
  });

  it('names every switch for a screen reader', () => {
    expect(check(isUnnamedSwitch)).toEqual(CLEAN);
  });

  it('tells every calendar field whose today it shows', () => {
    expect(check(isDateFieldWithoutZone)).toEqual(CLEAN);
  });

  it('gives small chips a touch area beyond what they draw', () => {
    expect(check(isSmallChipWithoutSlop)).toEqual(CLEAN);
  });

  it('draws every search box alike: `SearchInput`, or a magnifier in its slot', () => {
    expect(check(isBareSearchField)).toEqual(CLEAN);
  });

  it('draws no panel or sheet on a fixed light colour', () => {
    const fixed = /backgroundColor: '#(?:fff|ffffff|fee2e2|fef3c7|dcfce7|e5e7eb|f3f4f6)'/i;

    const exceptions = {
      'features/src/check-in/components/check-in-sheet.tsx': 'the dot in a filled radio button',
      'features/src/dispatch-console/components/resource-rows.tsx': 'the plate behind a department’s own type image, which is drawn for a light page',
      'features/src/training/components/lesson-launch-surface.web.tsx': 'the frame of an external lesson, which brings its own light page',
    } satisfies Exceptions;

    const offenders = FILES.flatMap((file) => (fixed.test(file.text) ? [file.fileName] : []));

    expect(offenders.filter((name) => !(name in exceptions))).toEqual([]);
    expect(Object.keys(exceptions).filter((name) => !offenders.includes(name))).toEqual([]);
  });

  it('recognises what it forbids', () => {
    expect(colorsSpinner(only('<ButtonSpinner color={colors.textInverse} />'))).toBe(true);
    expect(colorsSpinner(only('<ButtonSpinner className="mr-2" />'))).toBe(false);
    expect(usesLowContrastIcon(only("<Star color={isActive ? '#2563eb' : colors.icon} />"))).toBe(true);
    expect(isWhiteOnFill(elementsOf(parse('sample.tsx', '<Button><Plus color="#ffffff" /></Button>'))[1])).toBe(true);
    expect(isWhiteOnFill(elementsOf(parse('sample.tsx', '<View><Plus color="#ffffff" /></View>'))[1])).toBe(false);
    expect(usesPaleStatusText(only('<Text className="text-sm text-warning-600" />'))).toBe(true);
    expect(isTooFaintText(only('<Text className="text-xs text-typography-400" />'))).toBe(true);
    expect(isTooFaintText(only('<Text className="text-xs text-typography-500" />'))).toBe(false);
    expect(isPaleTextOnInfo(elementsOf(parse('sample.tsx', '<View className="bg-info-50"><Text className="text-info-700">x</Text></View>'))[1])).toBe(true);
    expect(isUnnamedSwitch(only('<Switch value={on} />'))).toBe(true);
    expect(isDateFieldWithoutZone(only('<DateTimeField value={day} />'))).toBe(true);
    expect(isDateFieldWithoutZone(only('<DateTimeField mode="time" value={clock} />'))).toBe(false);
    expect(isSmallChipWithoutSlop(only('<Pressable className="rounded-full px-3 py-1.5" />'))).toBe(true);
    expect(isBareSearchField(elementsOf(parse('sample.tsx', "<Input><InputField placeholder={t('calls.search')} /></Input>"))[1])).toBe(true);
    expect(isBareSearchField(elementsOf(parse('sample.tsx', "<Input><InputIcon as={Search} /><InputField placeholder={t('calls.search')} /></Input>"))[2])).toBe(false);
    expect(isSmallChipWithoutSlop(only('<Pressable className="rounded-full px-3 py-1.5" hitSlop={CHIP_HIT_SLOP} />'))).toBe(false);
  });
});

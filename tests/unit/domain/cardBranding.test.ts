import {
  CARD_BRAND_PRESETS,
  CARD_COLOR_OPTIONS,
  CARD_TEXT_DARK,
  CARD_TEXT_LIGHT,
  contrastRatio,
  isHexColor,
  readableTextColor,
} from '@/domain/cards/cardBranding';

describe('readableTextColor (FR-058)', () => {
  it('usa branco em cores escuras', () => {
    expect(readableTextColor('#820AD1')).toBe(CARD_TEXT_LIGHT);
    expect(readableTextColor('#242424')).toBe(CARD_TEXT_LIGHT);
    expect(readableTextColor('#2E6F55')).toBe(CARD_TEXT_LIGHT);
  });

  it('usa o texto escuro em cores claras', () => {
    expect(readableTextColor('#F2C230')).toBe(CARD_TEXT_DARK);
    expect(readableTextColor('#00B1EA')).toBe(CARD_TEXT_DARK);
    expect(readableTextColor('#FF7A00')).toBe(CARD_TEXT_DARK);
  });

  it('garante ao menos 4,5:1 em toda a paleta', () => {
    for (const color of CARD_COLOR_OPTIONS) {
      expect(contrastRatio(color, readableTextColor(color))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('CARD_BRAND_PRESETS', () => {
  it('só usa cores da paleta e domínios sem esquema', () => {
    for (const preset of CARD_BRAND_PRESETS) {
      expect(CARD_COLOR_OPTIONS).toContain(preset.cor);
      expect(preset.dominio).not.toMatch(/[/:]/);
    }
  });

  it('valida #RRGGBB', () => {
    expect(isHexColor('#820AD1')).toBe(true);
    expect(isHexColor('820AD1')).toBe(false);
    expect(isHexColor('#FFF')).toBe(false);
  });
});

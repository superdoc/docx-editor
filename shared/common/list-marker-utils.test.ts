import { describe, it, expect } from 'bun:test';
import {
  resolveListMarkerGeometry,
  resolveListTextStartPx,
  type MinimalWordLayout,
  type MinimalMarker,
} from './list-marker-utils.js';
import { LIST_MARKER_GAP, SPACE_SUFFIX_GAP_PX, DEFAULT_TAB_INTERVAL_PX } from './layout-constants.js';

describe('historical prefixes at the current paragraph text start', () => {
  for (const suffix of ['nothing', 'space', 'tab'] as const) {
    for (const textStart of [-14, 0, 82, 144]) {
      it(`preserves ${textStart}px text start for a ${suffix} prefix of either measured width`, () => {
        for (const glyphWidth of [10, 60]) {
          const reference: MinimalWordLayout = {
            indentLeftPx: 96,
            hangingPx: 24,
            firstLinePx: 0,
            tabsPx: [144],
            marker: { markerText: 'LONG.', justification: 'left', suffix },
          };
          const original = resolveListMarkerGeometry(reference, 96, 0, 24, () => glyphWidth)!;
          const current = { ...reference, textStartMode: 'paragraph' as const };
          const geometry = resolveListMarkerGeometry(
            current,
            96,
            Math.max(textStart - 96, 0),
            Math.max(96 - textStart, 0),
            () => glyphWidth,
          )!;
          expect(geometry.textStartPx).toBe(textStart);
          expect(geometry.markerTextWidthPx).toBe(glyphWidth);
          expect(geometry.suffixWidthPx).toBe(original.suffixWidthPx);
          expect(geometry.markerStartPx - original.markerStartPx).toBe(textStart - original.textStartPx);
        }
      });
    }
  }
});

describe('resolveListTextStartPx', () => {
  const mockMeasureMarkerText = (text: string): number => text.length * 8;
  const twipsToPx = (twips: number): number => twips / 15;

  describe('edge cases and validation', () => {
    it('returns undefined when no marker present', () => {
      const wordLayout: MinimalWordLayout = {};
      const result = resolveListTextStartPx(wordLayout, 36, 0, 18, mockMeasureMarkerText);
      expect(result).toBeUndefined();
    });

    it('returns undefined when wordLayout is undefined', () => {
      const result = resolveListTextStartPx(undefined, 36, 0, 18, mockMeasureMarkerText);
      expect(result).toBeUndefined();
    });

    it('handles NaN markerBoxWidthPx by using 0', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          markerBoxWidthPx: NaN,
          suffix: 'nothing',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(0);
    });

    it('handles negative markerBoxWidthPx by using 0', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          markerBoxWidthPx: -10,
          suffix: 'nothing',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(0);
    });

    it('handles NaN markerX in firstLineIndentMode by falling back to standard calculation', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        marker: {
          markerX: NaN,
          glyphWidthPx: 20,
          suffix: 'nothing',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 36, 0, 18, mockMeasureMarkerText);
      expect(result).toBe(38);
    });
  });

  describe('suffix handling', () => {
    describe('space suffix', () => {
      it('adds SPACE_SUFFIX_GAP_PX (4px) after marker', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 15,
            markerX: 0,
            suffix: 'space',
          },
          firstLineIndentMode: true,
        };
        const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
        expect(result).toBe(15 + SPACE_SUFFIX_GAP_PX);
      });

      it('uses measured width when glyphWidthPx not provided', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            markerText: 'ABC',
            markerX: 0,
            suffix: 'space',
          },
          firstLineIndentMode: true,
        };
        const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
        expect(result).toBe(24 + SPACE_SUFFIX_GAP_PX);
      });
    });

    describe('nothing suffix', () => {
      it('returns position immediately after marker', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 20,
            markerX: 10,
            suffix: 'nothing',
          },
          firstLineIndentMode: true,
        };
        const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
        expect(result).toBe(30);
      });
    });

    describe('tab suffix (default)', () => {
      it('uses tab suffix when not specified', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 20,
            markerX: 0,
          },
          firstLineIndentMode: true,
          textStartPx: 48,
        };
        const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
        expect(result).toBe(48);
      });
    });
  });

  describe('justification modes', () => {
    describe('left justification (default)', () => {
      it('uses tab-based spacing in standard mode', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 20,
            justification: 'left',
            suffix: 'tab',
          },
        };
        const indentLeft = 36;
        const firstLine = 0;
        const hanging = 18;
        const result = resolveListTextStartPx(wordLayout, indentLeft, firstLine, hanging, mockMeasureMarkerText);
        expect(result).toBe(48);
      });

      it('uses textStartPx when provided even in standard mode', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 20,
            justification: 'left',
            suffix: 'tab',
          },
          textStartPx: 50,
        };
        const indentLeft = 36;
        const firstLine = 0;
        const hanging = 18;
        const result = resolveListTextStartPx(wordLayout, indentLeft, firstLine, hanging, mockMeasureMarkerText);
        expect(result).toBe(50);
      });
    });

    describe('center/right justification', () => {
      it('uses the rendered tab stop for center justification in first-line mode', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 20,
            markerX: 0,
            justification: 'center',
            suffix: 'tab',
          },
          firstLineIndentMode: true,
        };
        const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
        expect(result).toBe(48);
      });

      it('uses the rendered tab stop for right justification in first-line mode', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 20,
            markerX: 28,
            justification: 'right',
            suffix: 'tab',
          },
          textStartPx: 120,
          firstLineIndentMode: true,
        };
        const result = resolveListTextStartPx(wordLayout, 48, 0, 0, mockMeasureMarkerText);
        expect(result).toBe(48);
      });

      it('uses the hanging width for right justification without a positive first-line indent', () => {
        const wordLayout: MinimalWordLayout = {
          marker: {
            glyphWidthPx: 20,
            markerX: 0,
            justification: 'right',
            suffix: 'tab',
          },
          firstLineIndentMode: true,
        };
        const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
        expect(result).toBe(20);
      });
    });
  });

  describe('first-line indent mode', () => {
    it('uses markerX for marker start position and tab-stop text start', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        marker: {
          markerX: 10,
          glyphWidthPx: 20,
          textStartX: 48,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 36, 0, 18, mockMeasureMarkerText);
      expect(result).toBe(36);
    });

    it('uses explicit tab stop when available and after marker', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        tabsPx: [24, 48, 72],
        marker: {
          markerX: 0,
          glyphWidthPx: 18,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(24);
    });

    it('prefers the next explicit tab stop over a stale first-line text start target', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        textStartPx: 48,
        tabsPx: [144],
        marker: {
          markerX: 0,
          glyphWidthPx: 20,
          suffix: 'tab',
        },
      };

      const geometry = resolveListMarkerGeometry(wordLayout, 0, 0, 0, mockMeasureMarkerText);

      expect(geometry).toEqual({
        markerStartPx: 0,
        markerTextWidthPx: 20,
        textStartPx: 144,
        suffixWidthPx: 124,
      });
      expect(resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText)).toBe(144);
    });

    it('uses the next default tab stop when no explicit tab stop is found', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        tabsPx: [12, 24],
        marker: {
          markerX: 0,
          glyphWidthPx: 30,
          textStartX: 56,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(48);
    });

    it('uses rendered tab stops instead of stale first-line text start targets', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        textStartPx: 100,
        marker: {
          markerX: 0,
          glyphWidthPx: 20,
          textStartX: 56,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(48);
    });

    it('uses the rendered default tab stop when textStartX is not provided', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        textStartPx: 48,
        marker: {
          markerX: 0,
          glyphWidthPx: 20,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(48);
    });

    it('uses default tab stops instead of flooring to LIST_MARKER_GAP', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        marker: {
          markerX: 0,
          glyphWidthPx: 20,
          textStartX: 22,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(48);
    });

    it('uses the next default tab stop when no explicit tab or text start is available', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        marker: {
          markerX: 0,
          glyphWidthPx: 20,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(48);
    });

    it('measures the SD-3426 first-line tab start used for justified list text', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        marker: {
          markerX: 48,
          glyphWidthPx: 18.65625,
          textStartX: 66,
          suffix: 'tab',
        },
      };
      const geometry = resolveListMarkerGeometry(wordLayout, 0, 48, 0, mockMeasureMarkerText);

      expect(geometry).toBeTruthy();
      expect(geometry!.markerStartPx).toBe(48);
      expect(geometry!.suffixWidthPx).toBeCloseTo(29.34375, 5);
      expect(geometry!.textStartPx).toBeCloseTo(96, 5);
    });
  });

  describe('standard hanging indent mode', () => {
    it('uses a direct numbering tab for a zero-indent list level', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 14.8,
          markerBoxWidthPx: 18,
          suffix: 'tab',
        },
        textStartPx: 0,
        tabsPx: [18.9333333333],
      };

      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);

      expect(result).toBeCloseTo(18.9333333333, 8);
    });

    it('ignores later paragraph tab stops when textStartPx is present', () => {
      const wordLayout: MinimalWordLayout = {
        marker: { glyphWidthPx: 10, suffix: 'tab' },
        textStartPx: 24,
        tabsPx: [48, 96],
      };
      const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

      expect(result).toBe(24);
    });

    it('uses an explicit suffix tab between the marker and inherited hanging text start (SD-4103)', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 6,
          suffix: 'tab',
        },
        textStartPx: 90,
        tabsPx: [42],
      };

      const geometry = resolveListMarkerGeometry(wordLayout, 90, 0, 66, mockMeasureMarkerText);

      expect(geometry).toEqual({
        markerStartPx: 24,
        markerTextWidthPx: 6,
        textStartPx: 42,
        suffixWidthPx: 12,
      });
    });

    it('aligns the direct-left control and inherited-left repro paragraph from SD-4103', () => {
      const marker: MinimalMarker = { glyphWidthPx: 6, suffix: 'tab' };
      const controlLayout: MinimalWordLayout = {
        marker,
        textStartPx: 42,
        tabsPx: [42],
      };
      const reproLayout: MinimalWordLayout = {
        marker,
        textStartPx: 90,
        tabsPx: [42],
      };

      const controlTextStart = resolveListTextStartPx(controlLayout, 42, 0, 18, mockMeasureMarkerText);
      const reproTextStart = resolveListTextStartPx(reproLayout, 90, 0, 66, mockMeasureMarkerText);

      expect(controlTextStart).toBe(42);
      expect(reproTextStart).toBe(controlTextStart);
    });

    it('aligns representative Bullet Points.docx rows at the explicit 630-twip suffix tab', () => {
      const marker: MinimalMarker = { glyphWidthPx: 6, suffix: 'tab' };
      const expectedTextStartPx = twipsToPx(630);
      const cases = [
        {
          label: 'direct left 630, hanging 270',
          indentLeft: twipsToPx(630),
          hanging: twipsToPx(270),
          textStart: twipsToPx(630),
        },
        {
          label: 'inherited left 1350, direct hanging 990',
          indentLeft: twipsToPx(1350),
          hanging: twipsToPx(990),
          textStart: twipsToPx(1350),
        },
        {
          label: 'direct left 720, inherited hanging 360',
          indentLeft: twipsToPx(720),
          hanging: twipsToPx(360),
          textStart: twipsToPx(720),
        },
        {
          label: 'direct left 360, firstLine 0',
          indentLeft: twipsToPx(360),
          hanging: 0,
          textStart: twipsToPx(360),
        },
        {
          label: 'direct left 648, hanging 288',
          indentLeft: twipsToPx(648),
          hanging: twipsToPx(288),
          textStart: twipsToPx(648),
        },
      ];

      for (const scenario of cases) {
        const wordLayout: MinimalWordLayout = {
          marker,
          textStartPx: scenario.textStart,
          tabsPx: [expectedTextStartPx],
        };

        const result = resolveListTextStartPx(
          wordLayout,
          scenario.indentLeft,
          0,
          scenario.hanging,
          mockMeasureMarkerText,
        );

        expect(result, scenario.label).toBeCloseTo(expectedTextStartPx, 8);
      }
    });

    it('ignores paragraph tabs before the marker glyph when choosing the marker suffix stop', () => {
      const wordLayout: MinimalWordLayout = {
        marker: { glyphWidthPx: 6, suffix: 'tab' },
        textStartPx: 90,
        tabsPx: [26],
      };

      const result = resolveListTextStartPx(wordLayout, 90, 0, 66, mockMeasureMarkerText);

      expect(result).toBe(90);
    });

    it('uses an explicit suffix tab before the next default stop when firstLine=0 overruns the indent target', () => {
      const wordLayout: MinimalWordLayout = {
        marker: { glyphWidthPx: 6, suffix: 'tab' },
        textStartPx: 24,
        tabsPx: [42],
      };

      const geometry = resolveListMarkerGeometry(wordLayout, 24, 0, 0, mockMeasureMarkerText);

      expect(geometry).toEqual({
        markerStartPx: 24,
        markerTextWidthPx: 6,
        textStartPx: 42,
        suffixWidthPx: 12,
      });
    });

    it('ignores far-right inline tabs when firstLine=0 overruns the indent target', () => {
      const wordLayout: MinimalWordLayout = {
        marker: { glyphWidthPx: 6, suffix: 'tab' },
        textStartPx: 24,
        tabsPx: [192],
      };

      const result = resolveListTextStartPx(wordLayout, 24, 0, 0, mockMeasureMarkerText);

      expect(result).toBe(48);
    });

    it('ignores numbering-tab metadata drift in tabsPx', () => {
      const wordLayout: MinimalWordLayout = {
        marker: { glyphWidthPx: 8, suffix: 'tab' },
        textStartPx: 24,
        tabsPx: [26],
      };
      const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

      expect(result).toBe(24);
    });

    it('leaves later inline tabs alone when resolving list prefix', () => {
      const wordLayout: MinimalWordLayout = {
        marker: { glyphWidthPx: 6, suffix: 'tab' },
        textStartPx: 24,
        tabsPx: [192],
      };
      const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

      expect(result).toBe(24);
    });

    it('advances a right-justified marker to the hanging text start, not the fixed gutter (SD-3778)', () => {
      const wordLayout: MinimalWordLayout = {
        marker: { glyphWidthPx: 10, justification: 'right', suffix: 'tab' },
      };
      const result = resolveListTextStartPx(wordLayout, 144, 0, 12, mockMeasureMarkerText);
      expect(result).toBe(144);
    });

    it('uses the explicit text start when a wide marker box still leaves clear space after the glyph', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 5,
          markerBoxWidthPx: 24,
          suffix: 'tab',
        },
        textStartPx: 24,
      };

      const result = resolveListTextStartPx(wordLayout, 24, 0, 24, mockMeasureMarkerText);

      expect(result).toBe(24);
    });

    it('uses markerBoxWidthPx to advance a zero-indent heading marker to the next default tab stop', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 11,
          markerBoxWidthPx: 18,
          suffix: 'tab',
        },
      };

      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);

      expect(result).toBe(DEFAULT_TAB_INTERVAL_PX);
    });

    it('calculates marker start from indents', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 18,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const firstLine = 0;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, firstLine, hanging, mockMeasureMarkerText);
      expect(result).toBe(48);
    });

    it('uses minimum gutter when currentPos exceeds textStart', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 30,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const firstLine = 0;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, firstLine, hanging, mockMeasureMarkerText);
      expect(result).toBe(96);
    });

    it('uses the indent text start when the marker leaves a positive gap', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 10,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const firstLine = 0;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, firstLine, hanging, mockMeasureMarkerText);
      expect(result).toBe(36);
    });

    it('uses actual tab width when positive (matches renderer)', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 12,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const firstLine = 0;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, firstLine, hanging, mockMeasureMarkerText);
      expect(result).toBe(36);
    });
  });

  describe('Step 8: hanging-overflow advances to next default tab stop', () => {
    it('advances to next default tab stop when marker overruns hanging space', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 25,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, 0, hanging, mockMeasureMarkerText);

      expect(result).toBe(48);
    });

    it('advances to next default tab stop when marker reaches the indent target', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 18,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, 0, hanging, mockMeasureMarkerText);

      expect(result).toBe(48);
    });

    it('advances to next default tab stop when hanging is zero and no textStartPx', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 10,
          suffix: 'tab',
        },
      };
      const indentLeft = 24;
      const hanging = 0;
      const result = resolveListTextStartPx(wordLayout, indentLeft, 0, hanging, mockMeasureMarkerText);

      expect(result).toBe(48);
    });
  });

  describe('Step 8: textStartPx target branch', () => {
    it('uses textStartPx when it exceeds currentPosStandard', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 10,
          suffix: 'tab',
        },
        textStartPx: 36,
      };
      const indentLeft = 36;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, 0, hanging, mockMeasureMarkerText);

      expect(result).toBe(36);
    });

    it('uses textStartPx directly when it already clears the visible marker glyph', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 15,
          suffix: 'tab',
        },
        textStartPx: 36,
      };
      const indentLeft = 36;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, 0, hanging, mockMeasureMarkerText);

      expect(result).toBe(36);
    });

    it('stops at the next default tab stop when the marker ends past textStartPx, however close to that stop', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 25,
          suffix: 'tab',
        },
        textStartPx: 36,
      };
      const result = resolveListTextStartPx(wordLayout, 36, 0, 18, mockMeasureMarkerText);

      expect(result).toBe(48);
      expect(result).not.toBe(43 + LIST_MARKER_GAP);
    });
  });

  describe('Step 8: implicit indent fallback', () => {
    it('uses indentLeft + firstLine when no textStartPx provided', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 8,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, 0, hanging, mockMeasureMarkerText);

      expect(result).toBe(36);
    });

    it('uses actual tab width for small positive gap (matches renderer)', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 14,
          suffix: 'tab',
        },
      };
      const indentLeft = 36;
      const hanging = 18;
      const result = resolveListTextStartPx(wordLayout, indentLeft, 0, hanging, mockMeasureMarkerText);

      expect(result).toBe(36);
    });
  });

  describe('Step 7: first-line indent mode uses rendered tab stops', () => {
    it('uses a close explicit tab stop without flooring to LIST_MARKER_GAP', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        tabsPx: [22],
        marker: {
          markerX: 0,
          glyphWidthPx: 20,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);

      expect(result).toBe(22);
    });

    it('uses real tab stop gap when it exceeds LIST_MARKER_GAP', () => {
      const wordLayout: MinimalWordLayout = {
        firstLineIndentMode: true,
        tabsPx: [36],
        marker: {
          markerX: 0,
          glyphWidthPx: 20,
          suffix: 'tab',
        },
      };
      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);

      expect(result).toBe(36);
    });
  });

  describe('regression-value tests (representative doc patterns)', () => {
    describe('standard level-1 list (indentLeft=24, hanging=18)', () => {
      it('short numbered marker "1." fits in hanging area', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 8, suffix: 'tab' },
          textStartPx: 24,
        };
        const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(24);
      });

      it('wide numbered marker "viii." overflows hanging area and snaps to next default tab stop', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 22, suffix: 'tab' },
          textStartPx: 24,
        };
        const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(DEFAULT_TAB_INTERVAL_PX);
      });

      it('bullet marker "•" fits comfortably in hanging area', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 6, suffix: 'tab' },
          textStartPx: 24,
        };
        const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(24);
      });
    });

    describe('level-2 list (indentLeft=48, hanging=18)', () => {
      it('sub-item marker fits in hanging area', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 12, suffix: 'tab' },
          textStartPx: 48,
        };
        const result = resolveListTextStartPx(wordLayout, 48, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(48);
      });
    });

    describe('tiny spacing pattern (small indents)', () => {
      it('marker fills entire indent with no overflow', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 10, suffix: 'tab' },
          textStartPx: 12,
        };
        const result = resolveListTextStartPx(wordLayout, 12, 0, 12, mockMeasureMarkerText);

        expect(result).toBe(12);
      });

      it('marker overflows tiny hanging space and snaps to next default tab stop', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 15, suffix: 'tab' },
          textStartPx: 12,
        };
        const result = resolveListTextStartPx(wordLayout, 12, 0, 10, mockMeasureMarkerText);

        expect(result).toBe(DEFAULT_TAB_INTERVAL_PX);
      });
    });

    describe('legal numbering pattern (wide markers)', () => {
      it('compound marker "1.1.1" overflows standard hanging and snaps to next default tab stop', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 30, suffix: 'tab' },
          textStartPx: 36,
        };
        const result = resolveListTextStartPx(wordLayout, 36, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(2 * DEFAULT_TAB_INTERVAL_PX);
      });

      it('parenthetical marker "(a)" fits in standard hanging', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 16, suffix: 'tab' },
          textStartPx: 36,
        };
        const result = resolveListTextStartPx(wordLayout, 36, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(36);
      });
    });

    describe('implicit indent fallback (no textStartPx)', () => {
      it('level-1 list with no textStartPx uses indentLeft', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 8, suffix: 'tab' },
        };
        const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(24);
      });

      it('wide marker with no textStartPx advances to next default tab stop', () => {
        const wordLayout: MinimalWordLayout = {
          marker: { glyphWidthPx: 25, suffix: 'tab' },
        };
        const result = resolveListTextStartPx(wordLayout, 24, 0, 18, mockMeasureMarkerText);

        expect(result).toBe(48);
      });
    });
  });

  describe('marker text measurement', () => {
    it('uses glyphWidthPx when provided', () => {
      const measureCalls: string[] = [];
      const trackingMeasure = (text: string): number => {
        measureCalls.push(text);
        return text.length * 8;
      };

      const wordLayout: MinimalWordLayout = {
        marker: {
          glyphWidthPx: 25,
          markerText: 'ABC',
          suffix: 'nothing',
        },
      };

      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, trackingMeasure);
      expect(result).toBe(25);
      expect(measureCalls).toHaveLength(0);
    });

    it('measures markerText when glyphWidthPx not provided', () => {
      const measureCalls: string[] = [];
      const trackingMeasure = (text: string): number => {
        measureCalls.push(text);
        return text.length * 8;
      };

      const wordLayout: MinimalWordLayout = {
        marker: {
          markerText: 'ABC',
          suffix: 'nothing',
        },
      };

      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, trackingMeasure);
      expect(result).toBe(24);
      expect(measureCalls).toEqual(['ABC']);
    });

    it('falls back to markerBoxWidthPx when measurement fails', () => {
      const failingMeasure = (): number => NaN;

      const wordLayout: MinimalWordLayout = {
        marker: {
          markerBoxWidthPx: 20,
          markerText: 'ABC',
          suffix: 'nothing',
        },
      };

      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, failingMeasure);
      expect(result).toBe(20);
    });

    it('uses 0 when no width information available', () => {
      const wordLayout: MinimalWordLayout = {
        marker: {
          suffix: 'nothing',
        },
      };

      const result = resolveListTextStartPx(wordLayout, 0, 0, 0, mockMeasureMarkerText);
      expect(result).toBe(0);
    });
  });
});

describe('list prefixes displaced by float exclusions', () => {
  const layout: MinimalWordLayout = {
    textStartPx: 24,
    marker: { markerText: '1.', glyphWidthPx: 12, markerBoxWidthPx: 18, suffix: 'tab', justification: 'left' },
  };
  it('keeps the marker visible and advances the suffix after the displaced origin', () => {
    const original = resolveListMarkerGeometry(layout, 24, 0, 24, () => 12);
    const displaced = resolveListMarkerGeometry(layout, 24, 0, 24, () => 12, 156);
    expect(original).toMatchObject({ markerStartPx: 0, textStartPx: 24 });
    expect(displaced).toMatchObject({ markerStartPx: 156, textStartPx: 204, suffixWidthPx: 36 });
  });
  it('preserves an authored numbering suffix stop that still clears the displaced marker', () => {
    const displaced = resolveListMarkerGeometry({ ...layout, tabsPx: [24, 180] }, 24, 0, 24, () => 12, 156);
    expect(displaced).toMatchObject({ markerStartPx: 156, textStartPx: 180, suffixWidthPx: 12 });
  });
});

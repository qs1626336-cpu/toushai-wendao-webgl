// Grid coordinates in source pixels, with foot anchors and zero-based transition frames.
export const XUANFU_SHEETS = [
  {
    "count": 135,
    "idle": {
      "file": "lianqi.webp",
      "w": 174,
      "h": 268,
      "cols": 15,
      "ax": 90,
      "ay": 260
    },
    "entry": 70,
    "resume": 84,
    "attack": {
      "file": "lianqi_attack.webp",
      "w": 278,
      "h": 312,
      "cols": 9,
      "ax": 146,
      "ay": 302
    }
  },
  {
    "count": 154,
    "idle": {
      "file": "zhuji.webp",
      "w": 306,
      "h": 332,
      "cols": 13,
      "ax": 177,
      "ay": 297
    },
    "entry": 140,
    "resume": 0,
    "attack": {
      "file": "zhuji_attack.webp",
      "w": 316,
      "h": 328,
      "cols": 8,
      "ax": 164,
      "ay": 292
    }
  },
  {
    "count": 79,
    "idle": {
      "file": "yuanying.webp",
      "w": 266,
      "h": 286,
      "cols": 9,
      "ax": 137,
      "ay": 281
    },
    "entry": 35,
    "resume": 49,
    "attack": {
      "file": "yuanying_attack.webp",
      "w": 368,
      "h": 326,
      "cols": 7,
      "ax": 141,
      "ay": 318
    }
  },
  {
    "count": 88,
    "idle": {
      "file": "huashen.webp",
      "w": 384,
      "h": 451,
      "cols": 10,
      "ax": 202,
      "ay": 373
    },
    "entry": 48,
    "resume": 62,
    "attack": {
      "file": "huashen_attack.webp",
      "w": 378,
      "h": 466,
      "cols": 9,
      "ax": 202,
      "ay": 392
    }
  }
] as const;

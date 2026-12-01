// Shamela's categories, by the ids its MCP server and turath use.
//
// The list is the one Shamela's MCP tools carry in their schema (v8.1.0, as
// recorded by the source spike in fixtures/sources/shamela-mcp/
// 03-tools-list.json). turath uses the same ids (spike: 9260 → 7, 1110 → 26,
// 12145 → 30, and `cat=14` returned only Ḥanafī books). A book the user
// imported records its category by name (Book.category, from the book's
// Shamela landing page), so this table is what lets a research profile's
// category ids filter the user's own books too.

export const SHAMELA_CATEGORIES: Readonly<Record<number, string>> = {
  1: 'العقيدة',
  2: 'الفرق والردود',
  3: 'التفسير',
  4: 'علوم القرآن وأصول التفسير',
  5: 'التجويد والقراءات',
  6: 'كتب السنة',
  7: 'شروح الحديث',
  8: 'التخريج والأطراف',
  9: 'العلل والسؤلات الحديثية',
  10: 'علوم الحديث',
  11: 'أصول الفقه',
  12: 'علوم الفقه والقواعد الفقهية',
  13: 'المنطق',
  14: 'الفقه الحنفي',
  15: 'الفقه المالكي',
  16: 'الفقه الشافعي',
  17: 'الفقه الحنبلي',
  18: 'الفقه العام',
  19: 'مسائل فقهية',
  20: 'السياسة الشرعية والقضاء',
  21: 'الفرائض والوصايا',
  22: 'الفتاوى',
  23: 'الرقائق والآداب والأذكار',
  24: 'السيرة النبوية',
  25: 'التاريخ',
  26: 'التراجم والطبقات',
  27: 'الأنساب',
  28: 'البلدان والرحلات',
  29: 'كتب اللغة',
  30: 'الغريب والمعاجم',
  31: 'النحو والصرف',
  32: 'الأدب',
  33: 'العروض والقوافي',
  34: 'الشعر ودواوينه',
  35: 'البلاغة',
  36: 'الجوامع',
  37: 'فهارس الكتب والأدلة',
  38: 'الطب',
  39: 'كتب عامة',
  40: 'علوم أخرى',
};

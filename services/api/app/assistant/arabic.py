"""Arabic wording of the check explanations, for answers to Arabic questions.

The checks write English. Here every sentence they can write is matched as a whole and given its fixed Arabic wording,
with the same names and numbers. If any part of an explanation is not in the list, the English text is kept: a safety
explanation is never half translated or guessed, and no language model is used.
"""

import re

_N = r"[\d,.]+"
_KIND = {"sodium": "الصوديوم", "energy": "الطاقة"}
_UNIT = {"mg": "مجم", "kcal": "سعر حراري", "µg": "ميكروجرام", "ug": "ميكروجرام", "mcg": "ميكروجرام"}
_LEVEL = {
    "the daily level of": "الحد اليومي وهو",
    "your highest estimated daily need of": "أعلى تقدير لاحتياجك اليومي وهو",
}
_UNITS, _KINDS, _LEVELS = "|".join(_UNIT), "|".join(_KIND), "|".join(_LEVEL)
_STATE = {"pregnant": "حامل", "breastfeeding": "بترضعي"}

_SENTENCES: list[tuple[str, str]] = [
    # allergies
    (r"(?P<f>[^.]+?) is linked to your recorded (?P<a>.+?) allergy\.", "{f} مرتبط بحساسية {a} المسجلة عندك."),
    (r'You recorded an allergy to (?P<a>.+?), and "(?P<f>.+?)" names it\.', "إنت مسجل حساسية من {a}، و«{f}» هو نفسها."),
    (
        r'Your allergies have not been filled in\. Blank means unknown, not "none"\.',
        "الحساسية عندك لسه متملتش. الخانة الفاضية معناها «مش معروف»، مش «مفيش».",
    ),
    (
        r'"(?P<a>[^"]+)" is outside the 9 allergen groups the knowledge graph covers, so no meal can be '
        r"checked for it\.",
        "«{a}» بره مجموعات الحساسية التسعة اللي قاعدة المعرفة بتغطيها، فمفيش وجبة ينفع تتفحص عشانها.",
    ),
    (
        r'"(?P<f>[^"]+)" is only a prediction and may match a recorded allergy\. Confirm or correct it\.',
        "«{f}» مجرد توقع وممكن يطابق حساسية مسجلة. أكده أو صححه.",
    ),
    (
        r'"(?P<f>[^"]+)" may hide an allergen, so it cannot be cleared\.',
        "«{f}» ممكن يكون فيه مسبب حساسية مش ظاهر، فمقدرش أستبعد الحساسية.",
    ),
    (r"You stated that you have no allergies\.", "إنت قلت إن معندكش حساسية."),
    (
        r"No ingredient is linked in the knowledge graph to (?P<a>.+?)\. This rests on the catalogue's ingredient "
        r"list; cross-contact in the kitchen is not known\.",
        "مفيش مكون مرتبط في قاعدة المعرفة بـ {a}. ده مبني على قائمة المكونات بس، واختلاط الأكل في المطبخ مش معروف.",
    ),
    (
        r'Only the name "(?P<f>.+?)" is known here, not what it contains, so it cannot be cleared for your recorded '
        r"allergies\.",
        "المعروف هنا اسم «{f}» بس، مش مكوناته، فمقدرش أستبعد الحساسية المسجلة عندك.",
    ),
    # foods and dietary rules
    (r'It is not known whether "(?P<f>.+?)" fits your dietary rules\.', "مش معروف إذا كان «{f}» ماشي مع قواعد أكلك."),
    (r'(?P<f>[^."]+) does not fit your rule "(?P<a>.+?)"\.', "{f} مش ماشي مع قاعدة أكلك «{a}»."),
    (r"A dietitian rejected this meal for you\.", "أخصائي تغذية رفض الوجبة دي ليك."),
    (
        r'Your dietary rule "(?P<a>.+?)" cannot be applied by the app, so it was not checked\.',
        "التطبيق مش قادر يطبق قاعدة أكلك «{a}»، فمتفحصتش.",
    ),
    # medicines
    (r"No medicine or supplement is recorded\.", "مفيش دوا أو مكمل متسجل عندك."),
    (
        r"More than (?P<a>\d+) medicines are recorded, which is more than can be checked\.",
        "متسجل أكتر من {a} أدوية، وده أكتر من اللي ينفع يتفحص.",
    ),
    (
        r'"(?P<a>[^"]+)" did not match a medicine\. No guess is made; enter its active ingredient\.',
        "«{a}» مطابقش أي دوا. مش هخمن؛ اكتب المادة الفعالة.",
    ),
    (
        r'Choose the exact product for "(?P<a>[^"]+)"\. Label instructions differ between products\.',
        "اختار المنتج بالظبط لـ «{a}». تعليمات النشرة بتختلف من منتج للتاني.",
    ),
    (
        r'The chosen product label does not belong to "(?P<a>[^"]+)"\.',
        "نشرة المنتج اللي اخترته مش بتاعة «{a}».",
    ),
    (
        r'"(?P<a>[^"]+)" has no product label in the knowledge graph \(it covers 8 medicines\), so meals cannot be '
        r"checked against it\.",
        "«{a}» ملوش نشرة في قاعدة المعرفة (بتغطي ٨ أدوية)، فمينفعش أفحص الوجبات معاه.",
    ),
    (r'"(?P<a>[^"]+)" could not be matched to one medicine\.', "«{a}» مقدرتش أطابقه بدوا واحد."),
    (
        r"(?P<f>[^.]+?) \+ (?P<a>[^:]+): (?P<n>\d+) human study record\(s\) exist for this pair\. A pharmacist or "
        r"doctor needs to review it\.",
        "{f} + {a}: فيه {n} دراسة على البشر مسجلة للاتنين مع بعض. لازم صيدلي أو دكتور يراجعها.",
    ),
    (
        r"The studies report different effects, and none is picked here\.",
        "الدراسات نتايجها مختلفة، ومش مختارين واحدة منها هنا.",
    ),
    (
        r"The recorded medicine is not taken by mouth, so food evidence does not apply\.",
        "الدوا المسجل مش بيتاخد بالفم، فأدلة الأكل متنطبقش عليه.",
    ),
    (
        r"The exact product is confirmed for (?P<a>.+?), and the knowledge graph holds no human study of it with these "
        r"ingredients\. The graph covers only 8 medicines and a sample of studies, so this is not proof that there is "
        r"no interaction\.",
        "المنتج بالظبط متأكد لـ {a}، وقاعدة المعرفة مفيهاش دراسة على البشر ليه مع المكونات دي. القاعدة بتغطي ٨ أدوية "
        "وعينة من الدراسات بس، فده مش دليل إن مفيش تعارض.",
    ),
    (
        r"The label of (?P<a>.+?) says that vitamin K in food may affect it\.",
        "نشرة {a} بتقول إن فيتامين ك في الأكل ممكن يأثر عليه.",
    ),
    (
        r"The vitamin K of this meal is not known, so it cannot be compared\.",
        "فيتامين ك في الأكل ده مش معروف، فمينفعش يتقارن.",
    ),
    (
        rf"This meal has (?P<n>{_N}) (?P<u>{_UNITS}), and (?P<m>{_N}) (?:{_UNITS}) or more counts as high on a food "
        r"label\. A pharmacist or doctor needs to review it\.",
        "الأكل ده فيه {n} {u}، ومن {m} {u} وطالع بيتحسب عالي على ملصق الأكل. لازم صيدلي أو دكتور يراجعه.",
    ),
    (
        rf"This meal has (?P<n>{_N}) (?P<u>{_UNITS}), below the (?P<m>{_N}) (?:{_UNITS}) a food label calls high\. "
        r"Ask your pharmacist before changing how much of it you usually eat\.",
        "الأكل ده فيه {n} {u}، أقل من {m} {u} اللي ملصق الأكل بيعتبرها عالية. اسأل الصيدلي قبل ما تغير الكمية اللي "
        "متعود تاكلها منه.",
    ),
    (
        r"(?P<f>[^.]+?) has no vitamin K value, so this meal's amount is not known\.",
        "{f} ملوش قيمة فيتامين ك، فكمية الوجبة مش معروفة.",
    ),
    # daily levels
    (
        r'"(?P<a>[^"]+)" may need its own nutrient limit, and no sourced limit for it is on file\.',
        "«{a}» ممكن يحتاج حد غذائي خاص بيه، ومفيش عندنا حد موثق بمصدر ليه.",
    ),
    (
        r"You recorded that you are (?P<s>pregnant|breastfeeding)\. The daily reference values on file are not for "
        r"that, so no meal can be compared with them\. A doctor or dietitian can advise you\.",
        "إنتي مسجلة إنك {s}. القيم اليومية اللي عندنا مش معمولة للحالة دي، فمينفعش نقارن بيها أي وجبة. الدكتور أو "
        "أخصائي التغذية يقدر ينصحك.",
    ),
    (
        r"Your date of birth is missing, and the daily reference values depend on age\.",
        "تاريخ ميلادك ناقص، والقيم اليومية بتعتمد على السن.",
    ),
    (r"No sourced daily sodium level is on file for this age\.", "مفيش حد صوديوم يومي موثق للسن ده."),
    (
        r"Your height or weight is missing, and your weight goal needs them to estimate daily energy\.",
        "طولك أو وزنك ناقص، وهدف الوزن محتاجهم عشان نقدر الطاقة اليومية.",
    ),
    (
        rf"You have already logged (?P<n>{_N}) (?P<u>{_UNITS}) of (?P<k>{_KINDS}) today, above (?P<l>{_LEVELS}) "
        rf"(?P<m>{_N}) (?:{_UNITS})\.",
        "إنت سجلت النهارده {n} {u} من {k}، وده فوق {l} {m} {u}.",
    ),
    (
        rf"With today's logged meals this would reach (?P<n>{_N}) (?P<u>{_UNITS}) of (?P<k>{_KINDS}), above "
        rf"(?P<l>{_LEVELS}) (?P<m>{_N}) (?:{_UNITS})\.",
        "مع وجبات النهارده المجموع هيوصل {n} {u} من {k}، وده فوق {l} {m} {u}.",
    ),
    (
        rf"With today's logged meals this makes (?P<n>{_N}) (?P<u>{_UNITS}) of (?P<k>{_KINDS}), within "
        rf"(?P<l>{_LEVELS}) (?P<m>{_N}) (?:{_UNITS})\.",
        "مع وجبات النهارده المجموع {n} {u} من {k}، وده في حدود {l} {m} {u}.",
    ),
    (rf"The (?P<k>{_KINDS}) of this meal is not fully known\.", "{k} في الوجبة دي مش معروف بالكامل."),
    (
        rf"A food you logged today has no (?P<k>{_KINDS}) value, so the day's total is unknown\.",
        "فيه أكل سجلته النهارده ملوش قيمة {k}، فمجموع اليوم مش معروف.",
    ),
    (
        r"Salt added while cooking or at the table is not counted; with it, the real sodium is higher\.",
        "الملح اللي بيتضاف في الطبخ أو على السفرة مش محسوب؛ ومعاه الصوديوم الحقيقي أعلى.",
    ),
    (
        r"Energy was not compared: the equations on file are for adults of 19 and over\.",
        "الطاقة متقارنتش: المعادلات اللي عندنا للبالغين من ١٩ سنة وطالع.",
    ),
    (
        r"Your health conditions are not filled in, so none were considered\.",
        "الحالات الصحية عندك متملتش، فمفيش حالة اتاخدت في الحساب.",
    ),
    # the graph
    (r"The knowledge graph did not answer\.", "قاعدة المعرفة مردتش."),
]
_COMPILED = [(re.compile(p), ar) for p, ar in _SENTENCES]
_WORDS = {"k": _KIND, "u": _UNIT, "l": _LEVEL, "s": _STATE}


def in_arabic(text: str) -> str:
    """The Arabic wording, or the English text unchanged if any sentence of it is not in the list."""
    out, rest = [], text.strip()
    while rest:
        for pattern, arabic in _COMPILED:
            if m := pattern.match(rest):
                values = {k: _WORDS.get(k, {}).get(v, v) for k, v in m.groupdict().items()}
                out.append(arabic.format(**values))
                rest = rest[m.end() :].lstrip()
                break
        else:
            return text
    return " ".join(out)

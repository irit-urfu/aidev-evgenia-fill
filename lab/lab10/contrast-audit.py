def luminance(color):
    rgb = [int(color[index:index + 2], 16) / 255 for index in (1, 3, 5)]
    corrected = [value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in rgb]
    return 0.2126 * corrected[0] + 0.7152 * corrected[1] + 0.0722 * corrected[2]


def contrast(first, second):
    light, dark = sorted((luminance(first), luminance(second)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


pairs = [
    ('primary text on paper', '#18324f', '#f8f6f1'),
    ('secondary text on card', '#607184', '#fffefa'),
    ('primary button text', '#ffffff', '#b64732'),
    ('teal label', '#176461', '#e4f2ee'),
    ('link on paper', '#247d7a', '#f8f6f1')
]
for label, text, background in pairs:
    ratio = contrast(text, background)
    print(f'{label}: {ratio:.2f}:1')
    assert ratio >= 4.5, label
print('Selected text contrast pairs: PASS (not a full WCAG audit)')

const managementCommittee = [
  ["१.", "श्री. प्रशांत देवळेकर", "अध्यक्ष"],
  ["२.", "सौ. सई वरवाटकर", "उपाध्यक्षा"],
  ["३.", "श्री. अशोक मेहेंदळे", "उपाध्यक्ष"],
  ["४.", "श्री. उल्हास पवार", "उपाध्यक्ष"],
  ["५.", "श्री. वसंत उदेग", "विश्वस्त"],
  ["६.", "डॉ. यतीन जाधव", "विश्वस्त"],
  ["७.", "श्री. राजेश खेडेकर", "कार्याध्यक्ष"],
  ["८.", "श्री. कुंदन खातू", "उपकार्याध्यक्ष"],
  ["९.", "श्री. मल्लेश लकेश्री", "कार्यवाह"],
  ["१०.", "श्री. सिद्धेश लाड", "कोषाध्यक्ष"],
  ["११.", "श्री. सुहास चव्हाण", "संचालक"],
  ["१२.", "सौ. शिल्पा जागुष्टे", "संचालिका"],
  ["१३.", "श्री. विलास चिपळूणकर", "संचालक"],
  ["१४.", "श्री. शालिग्राम विखारे", "संचालक"],
] as const

const collegeCommittee = [
  ["१.", "श्री. मल्लेश अ. लकेश्री", "अध्यक्ष"],
  ["२.", "श्री. सिद्धेश दि. लाड", "संस्था प्रतिनिधी"],
  ["३.", "श्री. सुहास स. चव्हाण", "संस्था प्रतिनिधी"],
  ["४.", "सौ. शिल्पा शै. जागुष्टे", "संस्था प्रतिनिधी"],
  ["५.", "श्री. शालिग्राम स. विखारे", "संस्था प्रतिनिधी"],
  ["६.", "सौ. अरुणा वि. सोमण", "प्राचार्य सचिव"],
  ["७.", "श्री. सुधीर अ. हुमणे", "शिक्षक प्रतिनिधी"],
  ["८.", "सौ. करिष्मा वै. गुरव", "शिक्षक प्रतिनिधी"],
  ["९.", "सौ. रेश्मा सु. चिखलकर", "शिक्षक प्रतिनिधी"],
  ["१०.", "श्री. अजित द. खेडेकर", "शिक्षकेतर प्रतिनिधी"],
  ["११.", "श्री. योगेश शं. चोगले", "शिक्षकेतर प्रतिनिधी"],
] as const

const developmentCommittee = [
  ["१", "श्री. मल्लेश लकेश्री", "अध्यक्ष"],
  ["२", "सौ. सई वरवाटकर", "संस्था प्रतिनिधी"],
  ["३", "श्री. प्रशांत देवळेकर", "संस्था प्रतिनिधी"],
  ["४", "श्री. सिद्धेश लाड", "संस्था प्रतिनिधी"],
  ["५", "श्री. प्रशांत पाटेकर", "सदस्य"],
  ["६", "श्री. प्रशांत यादव", "सदस्य"],
  ["७", "डॉ. अरुण पाटील", "सदस्य"],
  ["८", "श्री. निहार कोवळे", "सदस्य"],
  ["९", "श्री. योगेश बांडागळे", "सदस्य"],
  ["१०", "सौ. अरूणा सोमण", "प्राचार्या सचिव"],
  ["११", "श्री. सुधीर हुमणे", "शिक्षक प्रतिनिधी"],
  ["१२", "सौ. करिष्मा गुरव", "शिक्षक प्रतिनिधी"],
  ["१३", "सौ. रेश्मा पठाण", "शिक्षक प्रतिनिधी"],
  ["१४", "सौ. अनुजा पाथरे", "शिक्षकेतर प्रतिनिधी"],
] as const

const sections = [
  { id: "management-committee-heading", title: "Management Committee", lang: "mr", headers: ["अ.क्र.", "नाव", "पदनाम"], rows: managementCommittee, caption: "श्रीराम एज्युकेशन सोसायटी, चिपळूण (२०२५–२०३०)" },
  { id: "college-committee-heading", title: <>College Committee (<span lang="mr">कॉलेज कमिटी</span>)</>, lang: "mr", headers: ["अ.क्र.", "नाव", "पद"], rows: collegeCommittee },
  { id: "development-committee-heading", title: <span lang="mr">महाविद्यालय विकास समिती</span>, lang: "mr", headers: ["अ. क्र.", "नाव", "पद"], rows: developmentCommittee },
]

export default function Committee() {
  return (
    <div className="committee-page mx-auto max-w-6xl px-4 py-10 sm:py-16">
      <h1 className="mb-8 font-bold text-primary">Committee</h1>
      <div className="space-y-10">
        {sections.map(({ id, title, lang, headers, rows, caption }) => (
          <section key={id} className="min-w-0 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm sm:p-8">
            <h2 id={id} className="mb-4 border-l-4 border-amber-500 pl-3 font-bold text-primary">{title}</h2>
            <div role="region" aria-labelledby={id} tabIndex={0}
              className="overflow-x-auto rounded-xl border border-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <table lang={lang} aria-labelledby={id} className="w-full text-left text-sm leading-relaxed text-slate-700 sm:text-base">
                {caption && <caption className="bg-slate-50 px-2 py-3 text-left font-semibold text-primary sm:px-4">{caption}</caption>}
                <thead className="bg-primary text-white">
                  <tr>{headers.map(header => <th key={header} scope="col" className="px-2 py-2 first:w-px first:whitespace-nowrap sm:px-4">{header}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.map(([serial, name, designation]) => (
                    <tr key={serial} className="align-top">
                      <td className="whitespace-nowrap px-2 py-2 sm:px-4">{serial}</td>
                      <td className="px-2 py-2 sm:px-4">{name}</td>
                      <td className="px-2 py-2 sm:px-4">{designation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

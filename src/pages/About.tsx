import collegePhoto from "@/imports/1000323337.jpg"

const foundation = [
  {
    icon: "🎯",
    title: "Our Aim",
    statement:
      "To provide accessible, inclusive, and quality education that promotes academic excellence, character development, critical thinking, and lifelong learning, empowering every student to become a responsible and capable citizen.",
  },
  {
    icon: "🔭",
    title: "Our Vision",
    statement:
      "To emerge as a centre of educational excellence that inspires knowledge, innovation, integrity, and holistic development, enabling students to achieve their aspirations and contribute positively to society and the nation.",
  },
  {
    icon: "🎓",
    title: "Our Mission",
    points: [
      "To provide quality education through effective teaching and student-centred learning.",
      "To encourage critical thinking, creativity, research, and a spirit of inquiry.",
      "To promote discipline, ethical values, mutual respect, and social responsibility.",
      "To create an inclusive and supportive environment that recognises individual potential.",
      "To encourage participation in cultural, sports, and co-curricular activities.",
      "To equip students with the knowledge, skills, and confidence necessary for higher education, employment, and lifelong success.",
    ],
  },
]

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

const committees = [
  "National Service Scheme (NSS)",

  "Cultural & Events Committee",

  "Gymkhana & Sports Council",

  "Examination Cell",

  "Internal Quality Assurance Cell (IQAC)",

  "Anti-Ragging Squad",

  "Women Development Cell (WDC)",

  "Student Welfare & Counselling",
]

export default function About() {
  return (
    <div className="bg-slate-50 min-h-screen">
      {/* Page Header */}
      <div
        className="py-12 sm:py-16 px-4 text-white"
        style={{ backgroundColor: "#1e3764" }}
      >
        <div className="max-w-7xl mx-auto">
          <p className="text-orange-300 text-xs font-bold uppercase tracking-wider mb-2">
            Heritage & Governance
          </p>
          <h1
            className="text-3xl sm:text-4xl md:text-5xl font-bold leading-tight"
            style={{ fontFamily: "Fraunces, Georgia, serif" }}
          >
            About Our Institution
          </h1>
          <p className="mt-2 text-sm font-semibold leading-relaxed text-amber-300 sm:text-lg">
            Empowering Minds, Enriching Lives, Inspiring Futures.
          </p>
          <p className="text-blue-100 text-xs sm:text-sm mt-2 max-w-2xl leading-relaxed">
            Shriram Education Society's Shri. Anandrao Pawar Arts, Commerce and
            Science Mahavidyalaya, Chiplun.
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 sm:py-12">
        {/* About College Overview */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start mb-16">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
              <span>🏛️</span> Established in 2018-19
            </div>
            <h2
              className="text-2xl sm:text-3xl font-bold"
              style={{
                fontFamily: "Fraunces, Georgia, serif",
                color: "#1e3764",
              }}
            >
              Shri. Anandrao Pawar Mahavidyalaya
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              Shri. Anandrao Pawar Arts, Commerce and Science Mahavidyalaya,
              Kanganewadi, Khend, Chiplun was established in 2018-19 under the
              aegis of <strong>Shriram Education Society, Chiplun</strong> to
              provide accessible and quality higher education to students of
              Chiplun Taluka.
            </p>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              Shri Anandrao Pawar Jr. and Sr. College is committed to providing
              quality education and creating a supportive learning environment
              where students can discover their potential, develop essential
              skills, and achieve academic excellence.
            </p>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              The institution strives to nurture intellectual curiosity,
              discipline, creativity, and social responsibility among students.
              Through academic learning, co-curricular activities, and
              value-based education, the college aims to prepare students to
              meet future challenges with confidence and integrity.
            </p>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              We believe that education is not merely the acquisition of
              knowledge but a continuous process of character building, personal
              growth, and responsible citizenship. Our institution is dedicated
              to shaping capable, confident, and compassionate individuals who
              can contribute meaningfully to society.
            </p>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              The college offers Junior College (11th & 12th) in Arts, Commerce,
              and Science streams approved by the{" "}
              <strong>Maharashtra State Board</strong>, as well as Senior
              College (Degree) courses affiliated to the{" "}
              <strong>University of Mumbai</strong> and accredited by{" "}
              <strong>NAAC</strong>.
            </p>

            {/* Student Enrollment Highlights */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3">
              <div className="rounded-2xl p-5 border border-amber-200 bg-amber-50/70 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
                    Junior College
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-semibold">
                    11th & 12th
                  </span>
                </div>
                <p
                  className="text-3xl sm:text-4xl font-bold text-[#1e3764]"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  200
                </p>
                <p className="text-xs text-slate-700 font-semibold mt-1">
                  Enrolled Students
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Streams: Arts, Commerce, Science
                </p>
              </div>

              <div className="rounded-2xl p-5 border border-amber-200 bg-amber-50/70 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
                    Senior College
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-semibold">
                    Degree
                  </span>
                </div>
                <p
                  className="text-3xl sm:text-4xl font-bold text-[#1e3764]"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  350
                </p>
                <p className="text-xs text-slate-700 font-semibold mt-1">
                  Enrolled Students
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Streams: Arts, Commerce, Science
                </p>
              </div>
            </div>
          </div>

          {/* Campus Photo Display */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl overflow-hidden shadow-xl border-4 border-white bg-slate-900 aspect-[4/3] relative group">
              <img
                src={collegePhoto}
                alt="Shri Anandrao Pawar College Campus Building"
                className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-700 img-hd"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-transparent flex items-end p-5">
                <span className="text-white text-xs font-semibold bg-black/50 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/20">
                  📍 Kanganewadi, Khend, Chiplun Campus
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Aim, Vision, and Mission */}
        <section className="mb-16">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <p
              className="text-xs font-bold uppercase tracking-wider mb-1"
              style={{ color: "#e07b00" }}
            >
              Guiding Principles
            </p>
            <h2
              className="text-2xl sm:text-3xl font-bold"
              style={{
                fontFamily: "Fraunces, Georgia, serif",
                color: "#1e3764",
              }}
            >
              Our Institutional Pillars
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
            {foundation.map((f) => (
              <div
                key={f.title}
                className={`min-w-0 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 hover:shadow-lg transition-all duration-300 hover:border-amber-400 group ${f.points ? "md:col-span-2 lg:col-span-1" : ""}`}
              >
                <div aria-hidden="true" className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-3xl mb-4 group-hover:scale-110 transition-transform">
                  {f.icon}
                </div>
                <h3
                  className="font-bold text-lg sm:text-xl mb-4 text-[#1e3764]"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  {f.title}
                </h3>
                {f.points ? (
                  <ul className="list-disc space-y-3 ps-4 text-slate-600 text-xs sm:text-sm leading-relaxed marker:text-accent">
                    {f.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-600 text-xs sm:text-sm leading-relaxed">
                    {f.statement}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="mb-16 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm sm:p-8">
          <h2
            id="management-committee-heading"
            className="mb-4 border-l-4 border-amber-500 pl-3 font-bold text-primary"
          >
            Management Committee
          </h2>
          <div
            role="region"
            aria-labelledby="management-committee-heading"
            tabIndex={0}
            className="overflow-x-auto rounded-xl border border-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <table lang="mr" className="w-full text-left text-sm leading-relaxed text-slate-700 sm:text-base">
              <caption className="bg-slate-50 px-2 py-3 text-left font-semibold text-primary sm:px-4">
                श्रीराम एज्युकेशन सोसायटी, चिपळूण (२०२५–२०३०)
              </caption>
              <thead className="bg-primary text-white">
                <tr>
                  <th scope="col" className="w-px whitespace-nowrap px-2 py-2 sm:px-4">
                    अ.क्र.
                  </th>
                  <th scope="col" className="w-3/5 px-2 py-2 sm:px-4">नाव</th>
                  <th scope="col" className="px-2 py-2 sm:px-4">पदनाम</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {managementCommittee.map(([serial, name, designation]) => (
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

        {/* Co-Curricular & Student Support Committees */}
        <section className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-sm">
          <div className="text-center max-w-2xl mx-auto mb-6">
            <h2
              className="text-xl sm:text-2xl font-bold mb-1 text-[#1e3764]"
              style={{ fontFamily: "Fraunces, Georgia, serif" }}
            >
              Co-Curricular & Student Support Committees
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Student welfare cells and activity councils supporting holistic
              development.
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-2.5">
            {committees.map((item) => (
              <span
                key={item}
                className="text-xs sm:text-sm px-3.5 py-1.5 rounded-full font-medium border border-amber-200"
                style={{ backgroundColor: "#fff3e0", color: "#c06800" }}
              >
                ✓ {item}
              </span>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}

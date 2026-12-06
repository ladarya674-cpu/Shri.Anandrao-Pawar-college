const juniorStreams = [
  {
    stream: "Arts Stream",

    classes: ["11th Arts", "12th Arts"],

    info: "Comprehensive curriculum under Maharashtra State Board.",

    itAvailable: false,
  },

  {
    stream: "Commerce Stream",

    classes: ["11th Commerce", "12th Commerce"],

    info: "Commerce education with Information Technology (IT) option.",

    itAvailable: true,
  },

  {
    stream: "Science Stream",

    classes: ["11th Science", "12th Science"],

    info: "Science foundation with Information Technology (IT) option and laboratory practicals.",

    itAvailable: true,
  },
]

const seniorDegrees = [
  {
    title: "Bachelor in Arts (B.A.)",

    stream: "Arts Stream",

    duration: "3 Years (Undergraduate Degree)",

    affiliation: "Affiliated to University of Mumbai",

    description:
      "Undergraduate degree program in Arts stream offering foundational and specialized coursework in humanities and social sciences.",
  },

  {
    title: "Bachelor in Commerce (B.Com)",

    stream: "Commerce Stream",

    duration: "3 Years (Undergraduate Degree)",

    affiliation: "Affiliated to University of Mumbai",

    description:
      "Undergraduate degree program in Commerce providing comprehensive education in accounting, business, finance, and trade.",
  },

  {
    title: "Bachelor in Science (B.Sc.)",

    stream: "Science Stream",

    duration: "3 Years (Undergraduate Degree)",

    affiliation: "Affiliated to University of Mumbai",

    description:
      "Undergraduate degree program in Science emphasizing scientific theory, laboratory experiments, and practical applications.",
  },
]

type Faculty = {
  name: "Arts" | "Commerce" | "Science"
  subjects: readonly string[]
}

const collegeSubjectGroups: readonly { heading: string; faculties: readonly Faculty[] }[] = [
  {
    heading: "Junior College Subjects",
    faculties: [
      {
        name: "Arts",
        subjects: [
          "Marathi",
          "Hindi",
          "English",
          "History",
          "Geography",
          "Economics",
        ],
      },
      {
        name: "Commerce",
        subjects: [
          "Marathi",
          "IT",
          "English",
          "Economics",
          "Book Keeping & Accountancy",
          "Organization of Commerce",
          "Secretarial Practices",
        ],
      },
      {
        name: "Science",
        subjects: [
          "Marathi",
          "IT",
          "English",
          "Chemistry",
          "Physics",
          "Mathematics",
          "Geography",
          "Biology",
        ],
      },
    ],
  },
  {
    heading: "Senior College Subjects",
    faculties: [
      {
        name: "Arts",
        subjects: [
          "Marathi",
          "English",
          "History",
          "Economics",
          "Geography",
        ],
      },
      {
        name: "Commerce",
        subjects: [
          "Accountancy",
          "Commerce",
          "Business Economics",
        ],
      },
      {
        name: "Science",
        subjects: [
          "Chemistry",
          "Physics",
          "Mathematics",
        ],
      },
    ],
  },
]

function EnrollmentBadge({ count }: { count: number }) {
  return (
    <span className="self-start shrink-0 sm:self-center px-3.5 py-1.5 rounded-full bg-amber-400 text-slate-950 font-bold text-xs shadow-sm">
      {count} Students Enrolled
    </span>
  )
}

function FacultySubjectCard({ faculty }: { faculty: Faculty }) {
  return (
    <div className="min-w-0 p-5 rounded-xl bg-slate-50 border border-slate-200">
      <h4 className="mb-3 pb-2 border-b border-slate-200 font-bold text-base text-primary">
        Faculty of {faculty.name}
      </h4>
      <ul className="list-disc space-y-2 ps-5 text-sm leading-relaxed text-slate-700 wrap-break-word marker:text-amber-600">
        {faculty.subjects.map((subject, index) => (
          <li key={`${subject}-${index}`}>{subject}</li>
        ))}
      </ul>
    </div>
  )
}

export default function Academics() {
  return (
    <div className="bg-slate-50 min-h-screen">
      {/* Page Banner */}
      <div
        className="py-12 sm:py-16 px-4 text-white"
        style={{ backgroundColor: "#1e3764" }}
      >
        <div className="max-w-7xl mx-auto">
          <p className="text-orange-300 text-xs font-bold uppercase tracking-wider mb-2">
            Courses & Programs
          </p>
          <h1
            className="text-3xl sm:text-4xl md:text-5xl font-bold leading-tight"
            style={{ fontFamily: "Fraunces, Georgia, serif" }}
          >
            Academics
          </h1>
          <p className="text-blue-100 text-xs sm:text-sm mt-2 max-w-2xl leading-relaxed">
            Higher Secondary (Junior College) and Undergraduate Degree education
            across Arts, Commerce, and Science streams.
          </p>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-8 sm:py-12 space-y-10 sm:space-y-12">
        {/* 1. Junior College Section */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          {/* Header */}
          <div
            className="bg-primary p-5 sm:p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 block mb-1">
                Higher Secondary (11th & 12th)
              </span>
              <h2
                className="font-bold text-lg sm:text-xl"
                style={{ fontFamily: "Fraunces, Georgia, serif" }}
              >
                Shri. Anandrao Pawar Junior College
              </h2>
              <p className="text-blue-200 text-xs mt-0.5">
                Approved by Maharashtra State Board
              </p>
            </div>
            <EnrollmentBadge count={200} />
          </div>

          {/* Junior College Streams Grid */}
          <div className="p-5 sm:p-6">
            <div className="mb-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                Available Streams:{" "}
                <span className="text-[#1e3764]">Arts, Commerce, Science</span>
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {juniorStreams.map((item) => (
                <div
                  key={item.stream}
                  className="rounded-xl border border-slate-200 p-5 bg-slate-50 flex flex-col justify-between"
                >
                  <div>
                    <h3
                      className="font-bold text-base text-[#1e3764] mb-2"
                      style={{ fontFamily: "Fraunces, Georgia, serif" }}
                    >
                      {item.stream}
                    </h3>
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {item.classes.map((c) => (
                        <span
                          key={c}
                          className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                    <p className="text-slate-600 text-xs leading-relaxed mb-3">
                      {item.info}
                    </p>
                  </div>
                  {item.itAvailable && (
                    <div className="pt-2 border-t border-slate-200">
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full text-amber-800 bg-amber-100 border border-amber-200 inline-block">
                        ★ IT Subject Available
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 2. Senior College (Degree) Section */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          {/* Header */}
          <div
            className="bg-primary p-5 sm:p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 block mb-1">
                Undergraduate Degree Programs
              </span>
              <h2
                className="font-bold text-lg sm:text-xl"
                style={{ fontFamily: "Fraunces, Georgia, serif" }}
              >
                Shri. Anandrao Pawar Arts, Commerce, Science Mahavidyalaya
              </h2>
              <p className="text-blue-100 text-xs mt-0.5">
                Affiliated to University of Mumbai · NAAC Accredited
              </p>
            </div>
            <EnrollmentBadge count={350} />
          </div>

          {/* Senior College Degree Programs */}
          <div className="p-5 sm:p-6">
            <div className="mb-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                Available Streams:{" "}
                <span className="text-[#1e3764]">Arts, Commerce, Science</span>
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {seniorDegrees.map((deg) => (
                <div
                  key={deg.title}
                  className="rounded-xl border border-slate-200 p-5 bg-slate-50 flex flex-col justify-between"
                >
                  <div>
                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-800 mb-2 inline-block">
                      {deg.stream}
                    </span>
                    <h3
                      className="font-bold text-base sm:text-lg text-[#1e3764] mb-1"
                      style={{ fontFamily: "Fraunces, Georgia, serif" }}
                    >
                      {deg.title}
                    </h3>
                    <p className="text-xs font-semibold text-amber-700 mb-2">
                      {deg.duration}
                    </p>
                    <p className="text-slate-600 text-xs leading-relaxed">
                      {deg.description}
                    </p>
                  </div>
                  <div className="pt-3 mt-3 border-t border-slate-200 text-[11px] text-slate-500 font-medium">
                    ✓ {deg.affiliation}
                  </div>
                </div>
              ))}
              <div className="rounded-xl border border-slate-200 p-5 bg-slate-50 flex flex-col justify-between">
                <h3
                  className="font-bold text-base sm:text-lg text-[#1e3764] mb-1"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  Professional Course
                </h3>
                <div className="pt-3 mt-3 border-t border-slate-200 text-[11px] text-slate-500 font-medium">
                  ✓ Affiliated to University of Mumbai
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Academic Faculties & Subject Disciplines */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-primary px-6 sm:px-8 py-5 sm:py-6 text-left text-white">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1">
              Academic Structure
            </p>
            <h2 className="text-xl sm:text-2xl font-bold">
              Academic Faculties & Subject Disciplines
            </h2>
          </div>

          <div className="space-y-8 p-6 sm:p-8">
            {collegeSubjectGroups.map(({ heading, faculties }) => (
              <section key={heading}>
                <h3 className="mb-4 border-b border-slate-200 pb-2 text-lg font-bold text-primary">
                  {heading}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {faculties.map((faculty) => (
                    <FacultySubjectCard key={faculty.name} faculty={faculty} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>

        {/* 4. Admission Inquiry Callout */}
      </div>
    </div>
  )
}

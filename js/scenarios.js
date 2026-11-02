/* ==========================================================================
   Campus Pool — scenarios.js
   Ten hand-tuned teaching scenarios for the algorithm demo, plus seed
   profiles and demo request/offer data for the app.
   Every outcome is COMPUTED by the engine; `expected` exists for the
   self-test and for the "What this demonstrates" copy.
   ========================================================================== */
(function (global) {
  'use strict';

  const Engine = global.CP && global.CP.Engine
    ? global.CP.Engine
    : (typeof require !== 'undefined' ? require('./engine.js') : null);
  const City = global.CP && global.CP.City
    ? global.CP.City
    : (typeof require !== 'undefined' ? require('./city.js') : null);

  const COLORS = ['#22c55e', '#38bdf8', '#f472b6', '#f59e0b', '#a78bfa',
    '#fb7185', '#2dd4bf', '#eab308', '#60a5fa', '#f97316'];

  /* ---------------------------------------------------------------------
     Student profiles for the mock login and seeded users.
     --------------------------------------------------------------------- */
  const PROFILES = [
    { id: 'u1', name: 'Aarav Menon', dept: 'Computer Science', year: '3rd year', rating: 4.8, gender: 'M', verified: true, hostel: 'Hostel Block A' },
    { id: 'u2', name: 'Meera Iyer', dept: 'Electronics', year: '2nd year', rating: 4.9, gender: 'F', verified: true, hostel: 'Hostel Block B' },
    { id: 'u3', name: 'Rohan Kulkarni', dept: 'Mechanical', year: '4th year', rating: 4.6, gender: 'M', verified: true, hostel: 'Hostel Block A' },
    { id: 'u4', name: 'Sana Sheikh', dept: 'Design', year: '3rd year', rating: 4.7, gender: 'F', verified: true, hostel: 'Hostel Block B' },
    { id: 'u5', name: 'Dev Patel', dept: 'Civil', year: '2nd year', rating: 3.9, gender: 'M', verified: true, hostel: 'Hostel Block A' },
    { id: 'u6', name: 'Ananya Rao', dept: 'Computer Science', year: '1st year', rating: 4.5, gender: 'F', verified: true, hostel: 'Hostel Block B' }
  ];

  function rider(id, name, start, dest, departTime, extra) {
    return Object.assign({
      id,
      name,
      vehicle: '2W',
      start,
      dest,
      departTime,
      freeSeats: 1,
      maxDetourKm: 1.5,
      rating: 4.6,
      gender: 'M',
      verified: true,
      womenVerified: true,
      active: true,
      plate: 'KA 05 ' + String.fromCharCode(65 + (id.charCodeAt(1) || 0)) + ' ' +
        (1000 + (id.charCodeAt(id.length - 1) || 0) * 37)
    }, extra || {});
  }

  /* ---------------------------------------------------------------------
     Scenario definitions
     --------------------------------------------------------------------- */
  const scenarios = [
    {
      id: 'S01',
      title: 'Perfect match',
      difficulty: 'Easy',
      teaches: 'The baseline pipeline: build paths, index nodes, intersect search areas, then rank.',
      config: {},
      passenger: {
        id: 'P1', name: 'Meera Iyer', pickup: 'Hostel Block A',
        drop: 'Metro Station', time: '08:30', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Arjun Nair', 'Hostel Block B', 'Metro Station', '08:28', {
          vehicle: '4W', freeSeats: 3, maxDetourKm: 1.5, rating: 4.8,
          gender: 'M', plate: 'KA 05 AB 4821'
        }),
        rider('R2', 'Kiran Shetty', 'Bus Stand', 'City Hospital', '08:30', {
          vehicle: '2W', rating: 4.4, color: COLORS[1]
        }),
        rider('R3', 'Priya Das', 'Railway Station', 'City Mall', '08:30', {
          vehicle: '4W', freeSeats: 2, rating: 4.7, gender: 'F', color: COLORS[2]
        })
      ],
      expected: {
        winner: 'R1',
        ranking: ['R1'],
        pruned: { R2: 'intersection', R3: 'intersection' },
        notes: 'R1 shares the Hostel→Metro corridor. R2 and R3 never enter the pickup search area.'
      }
    },
    {
      id: 'S02',
      title: 'Multiple riders, closest wins',
      difficulty: 'Easy',
      teaches: 'Ranking by average walking distance: (d(R_S, X_a) + d(R_D, X_b)) / 2.',
      config: {},
      passenger: {
        id: 'P2', name: 'Rohan Kulkarni', pickup: 'Campus Main Gate',
        drop: 'Tech Park', time: '09:00', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Neha Menon', { x: 4, y: 4 }, 'Tech Park', '09:00', {
          vehicle: '4W', freeSeats: 3, maxDetourKm: 2, rating: 4.8,
          gender: 'F', color: COLORS[0]
        }),
        rider('R2', 'Vikram Rao', { x: 4, y: 3 }, 'Tech Park', '08:58', {
          vehicle: '2W', rating: 4.5, color: COLORS[1]
        }),
        rider('R3', 'Sneha Pillai', { x: 0, y: 6 }, 'Tech Park', '09:01', {
          vehicle: '4W', freeSeats: 2, maxDetourKm: 2, rating: 4.7,
          gender: 'F', color: COLORS[2]
        })
      ],
      expected: {
        winner: 'R1',
        ranking: ['R1', 'R2', 'R3'],
        notes: 'R1 passes through the gate, R2 runs one block north, R3 runs two blocks south. Lower average walk wins.'
      }
    },
    {
      id: 'S03',
      title: 'Wrong direction',
      difficulty: 'Medium',
      teaches: 'A shared road is not enough: sequence(X_a) must be smaller than sequence(X_b).',
      config: {},
      passenger: {
        id: 'P3', name: 'Ananya Rao', pickup: 'Central Library',
        drop: 'Campus Main Gate', time: '09:10', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Aditya Joshi', 'Campus Main Gate', 'Central Library', '09:10', {
          vehicle: '4W', freeSeats: 2, rating: 4.9, color: COLORS[0]
        }),
        rider('R2', 'Farah Khan', { x: 9, y: 3 }, { x: 3, y: 6 }, '09:08', {
          vehicle: '2W', freeSeats: 2, maxDetourKm: 2.5, rating: 4.5,
          gender: 'F', color: COLORS[1]
        })
      ],
      expected: {
        winner: 'R2',
        ranking: ['R2'],
        pruned: { R1: 'direction' },
        notes: 'R1 traverses the same road backwards; its drop node is sequenced before its pickup node.'
      }
    },
    {
      id: 'S04',
      title: 'Detour too large',
      difficulty: 'Medium',
      teaches: 'A geometric match is rejected when the extra distance exceeds the rider’s limit.',
      config: { searchRadius: 1.4 },
      passenger: {
        id: 'P4', name: 'Dev Patel', pickup: 'Sports Complex',
        drop: 'Railway Station', time: '17:30', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Ishaan Verma', 'Sports Complex', { x: 5, y: 5 }, '17:30', {
          vehicle: '2W', freeSeats: 1, maxDetourKm: 1.0, rating: 4.7, color: COLORS[0]
        }),
        rider('R2', 'Tara George', 'Sports Complex', { x: 9, y: 7 }, '17:28', {
          vehicle: '4W', freeSeats: 2, maxDetourKm: 1.0, rating: 4.6,
          gender: 'F', color: COLORS[1]
        })
      ],
      expected: {
        winner: 'R2',
        ranking: ['R2'],
        pruned: { R1: 'conditions' },
        notes: 'R1 passes the pickup but its drop-off candidate is 1.25 km away, so the out-and-back detour is 2.5 km vs a 1.0 km limit.'
      }
    },
    {
      id: 'S05',
      title: 'No free seats',
      difficulty: 'Easy',
      teaches: 'The seat condition runs before ranking; a full four-wheeler cannot win on geometry.',
      config: {},
      passenger: {
        id: 'P5', name: 'Sana Sheikh', pickup: 'Hostel Block A',
        drop: 'City Mall', time: '10:00', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Kabir Singh', 'Hostel Block B', 'City Mall', '10:00', {
          vehicle: '4W', freeSeats: 0, maxDetourKm: 2, rating: 4.9, color: COLORS[0]
        }),
        rider('R2', 'Nisha Bose', { x: 4, y: 6 }, 'City Mall', '09:58', {
          vehicle: '2W', freeSeats: 1, maxDetourKm: 2, rating: 4.4,
          gender: 'F', color: COLORS[1]
        })
      ],
      expected: {
        winner: 'R2',
        ranking: ['R2'],
        pruned: { R1: 'conditions' },
        notes: 'R1 has the better score but zero free seats. R2’s slightly longer walk is accepted.'
      }
    },
    {
      id: 'S06',
      title: 'Time window mismatch',
      difficulty: 'Medium',
      teaches: 'Departure time and travel time to the pickup must land inside the ±15 minute window.',
      config: {},
      passenger: {
        id: 'P6', name: 'Aarav Menon', pickup: 'Campus Main Gate',
        drop: 'Metro Station', time: '08:30', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Yash Bhat', { x: 6, y: 8 }, 'Metro Station', '09:05', {
          vehicle: '2W', freeSeats: 2, rating: 4.6, color: COLORS[0]
        }),
        rider('R2', 'Diya Kapoor', { x: 6, y: 6 }, 'Metro Station', '08:20', {
          vehicle: '4W', freeSeats: 2, rating: 4.7, gender: 'F', color: COLORS[1]
        }),
        rider('R3', 'Manav Shah', 'Lake Layout', 'Metro Station', '08:50', {
          vehicle: '2W', freeSeats: 1, rating: 4.5, color: COLORS[2]
        })
      ],
      expected: {
        winner: 'R2',
        ranking: ['R2'],
        pruned: { R1: 'conditions', R3: 'conditions' },
        notes: 'R1 is 35 min late at the pickup; R3 is pre-scheduled but reaches the gate 22 min after the passenger. R2 lands 11 min early.'
      }
    },
    {
      id: 'S07',
      title: 'No match found',
      difficulty: 'Easy',
      teaches: 'Empty intersections produce a clean, non-crashing “no match” outcome.',
      config: {},
      passenger: {
        id: 'P7', name: 'Priya Das', pickup: 'Lake Layout',
        drop: 'Tech Park', time: '18:15', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Sameer Roy', 'Railway Station', 'City Mall', '18:10', {
          vehicle: '2W', freeSeats: 1, color: COLORS[0]
        }),
        rider('R2', 'Ira Deshmukh', 'Sports Complex', 'Bus Stand', '18:12', {
          vehicle: '4W', freeSeats: 2, rating: 4.8, gender: 'F', color: COLORS[1]
        })
      ],
      expected: {
        winner: null,
        ranking: [],
        pruned: { R1: 'intersection', R2: 'intersection' },
        notes: 'Neither route enters the pickup or drop search area. The UI offers retry, widen search and schedule.'
      }
    },
    {
      id: 'S08',
      title: 'Circle vs bounding box',
      difficulty: 'Hard',
      teaches: 'The paper’s bbox is cheaper but admits corner candidates the circle excludes — an accuracy trade-off.',
      config: { searchShape: 'bbox' },
      passenger: {
        id: 'P8', name: 'Farah Khan', pickup: 'City Hospital',
        drop: 'Campus Main Gate', time: '09:00', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Nikhil Jain', { x: 8, y: 0 }, { x: 5, y: 5 }, '09:00', {
          vehicle: '2W', freeSeats: 1, maxDetourKm: 2.5, rating: 4.6, color: COLORS[0]
        }),
        rider('R2', 'Zoya Ali', { x: 2, y: 1 }, { x: 6, y: 5 }, '09:00', {
          vehicle: '4W', freeSeats: 2, rating: 4.8, gender: 'F', color: COLORS[1]
        })
      ],
      expected: {
        winner: 'R2',
        ranking: ['R2', 'R1'],
        circleWinner: 'R2',
        bboxAdmits: 'R1',
        notes: 'R1 crosses the bbox corner at 0.78 km from the hospital — inside the box, outside the 0.6 km circle. R2 is the better match in both modes.'
      }
    },
    {
      id: 'S09',
      title: 'Reject cascade',
      difficulty: 'Medium',
      teaches: 'Riders are asked in rank order. A rejection hands the request to the next candidate.',
      config: {},
      passenger: {
        id: 'P9', name: 'Nisha Bose', pickup: 'Hostel Block B',
        drop: 'City Mall', time: '11:00', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Rahul Naik', 'Hostel Block A', 'City Mall', '11:00', {
          vehicle: '2W', freeSeats: 2, rating: 4.8, color: COLORS[0]
        }),
        rider('R2', 'Pooja Hegde', { x: 4, y: 8 }, 'City Mall', '11:00', {
          vehicle: '4W', freeSeats: 2, rating: 4.7, gender: 'F', color: COLORS[1]
        }),
        rider('R3', 'Aman Gupta', { x: 5, y: 7 }, 'City Mall', '11:00', {
          vehicle: '2W', freeSeats: 2, maxDetourKm: 2.0, rating: 4.5, color: COLORS[2]
        })
      ],
      rejectScript: ['R1', 'R2'],
      expected: {
        winner: 'R3',
        ranking: ['R1', 'R2', 'R3'],
        notes: 'R1 and R2 reject in the animation; the decision queue hands the ride to R3.'
      }
    },
    {
      id: 'S10',
      title: 'Campus rush hour',
      difficulty: 'Hard',
      teaches: 'Everything at once: pre-filters, direction, seats, time, detour and a rating tie-break.',
      config: { searchRadius: 0.7 },
      passenger: {
        id: 'P10', name: 'Ananya Rao', pickup: 'Hostel Block A',
        drop: 'Central Library', time: '08:45', seats: 1,
        preference: { vehicle: 'any', womenOnly: false }
      },
      riders: [
        rider('R1', 'Nitin Rao', 'Central Library', 'Hostel Block A', '08:45', {
          vehicle: '2W', freeSeats: 2, rating: 4.7, color: COLORS[0]
        }),
        rider('R2', 'Bhavya Shah', { x: 8, y: 3 }, { x: 1, y: 8 }, '08:44', {
          vehicle: '2W', freeSeats: 2, rating: 4.6, color: COLORS[1]
        }),
        rider('R3', 'Karan Mehta', 'Hostel Block B', 'Central Library', '08:45', {
          vehicle: '4W', freeSeats: 0, rating: 4.8, color: COLORS[2]
        }),
        rider('R4', 'Ritu Sen', { x: 1, y: 6 }, 'Central Library', '08:45', {
          vehicle: '4W', freeSeats: 0, rating: 4.7, gender: 'F', color: COLORS[3]
        }),
        rider('R5', 'Omkar Patil', { x: 3, y: 6 }, 'Central Library', '09:30', {
          vehicle: '2W', freeSeats: 2, rating: 4.6, color: COLORS[4]
        }),
        rider('R6', 'Leela Nair', { x: 1, y: 5 }, 'Central Library', '08:05', {
          vehicle: '2W', freeSeats: 2, rating: 4.5, gender: 'F', color: COLORS[5]
        }),
        rider('R7', 'Gaurav Bose', { x: 4, y: 8 }, 'Central Library', '08:44', {
          vehicle: '2W', freeSeats: 2, maxDetourKm: 0.3, rating: 4.4, color: COLORS[6]
        }),
        rider('R8', 'Tanvi Roy', 'Railway Station', 'City Mall', '08:45', {
          vehicle: '2W', freeSeats: 2, rating: 4.6, gender: 'F', color: COLORS[7]
        }),
        rider('R9', 'Abhay Menon', { x: 4, y: 6 }, 'Central Library', '08:45', {
          vehicle: '2W', freeSeats: 2, rating: 4.5, color: COLORS[8]
        }),
        rider('R10', 'Sara Khan', { x: 4, y: 6 }, 'Central Library', '08:44', {
          vehicle: '4W', freeSeats: 2, rating: 4.9, gender: 'F', color: COLORS[9]
        })
      ],
      expected: {
        winner: 'R10',
        ranking: ['R10', 'R9'],
        pruned: { R1: 'direction', R2: 'direction', R3: 'conditions', R4: 'conditions', R5: 'conditions', R6: 'conditions', R7: 'conditions', R8: 'intersection' },
        notes: 'Funnel 10 → 9 (outside area) → 7 (direction) → 2 (seats/time/detour). R9 and R10 tie at 250 m; R10 wins on 4.9 rating.'
      }
    }
  ];

  // Attach colors where a scenario did not supply one, and normalise
  // every rider through the engine's resolver so the demo and app share
  // exactly the same offer objects.
  scenarios.forEach((scenario) => {
    scenario.riders.forEach((r, i) => {
      if (!r.color) r.color = COLORS[i % COLORS.length];
      r.verified = r.verified !== false;
      r.womenVerified = r.gender === 'F' ? r.womenVerified !== false : false;
    });
    scenario.passenger.pickupLabel = landmarkLabel(scenario.passenger.pickup);
    scenario.passenger.dropLabel = landmarkLabel(scenario.passenger.drop);
  });

  function landmarkLabel(value) {
    if (typeof value === 'string') {
      const lm = City.LANDMARKS.find((l) => l.name === value || l.short === value);
      return lm ? lm.name : value;
    }
    return 'Pinned location';
  }

  /* ---------------------------------------------------------------------
     Seed data for the app (Part 1)
     --------------------------------------------------------------------- */
  const seedRiders = [
    rider('A1', 'Arjun Nair', 'Hostel Block B', 'Metro Station', '08:28', {
      vehicle: '4W', freeSeats: 3, maxDetourKm: 1.5, rating: 4.8,
      gender: 'M', department: 'Computer Science', hostel: 'Hostel Block B',
      plate: 'KA 05 AB 4821', active: true, color: COLORS[0]
    }),
    rider('A2', 'Diya Kapoor', { x: 6, y: 6 }, 'Metro Station', '08:20', {
      vehicle: '4W', freeSeats: 2, maxDetourKm: 1.8, rating: 4.7,
      gender: 'F', department: 'Electronics', hostel: 'Hostel Block A',
      plate: 'KA 05 CD 7710', active: true, color: COLORS[1]
    }),
    rider('A3', 'Tara George', 'Central Library', 'Tech Park', '09:05', {
      vehicle: '2W', freeSeats: 1, maxDetourKm: 1.2, rating: 4.6,
      gender: 'F', department: 'Design', hostel: 'Hostel Block B',
      plate: 'KA 05 EF 2290', active: true, color: COLORS[2]
    }),
    rider('A4', 'Rahul Naik', 'Hostel Block A', 'City Mall', '11:00', {
      vehicle: '2W', freeSeats: 1, maxDetourKm: 1.5, rating: 4.8,
      gender: 'M', department: 'Mechanical', hostel: 'Hostel Block A',
      plate: 'KA 05 GH 9054', active: true, color: COLORS[3]
    }),
    rider('A5', 'Zoya Ali', { x: 2, y: 1 }, { x: 6, y: 5 }, '09:00', {
      vehicle: '4W', freeSeats: 2, maxDetourKm: 2.0, rating: 4.9,
      gender: 'F', department: 'Computer Science', hostel: 'Hostel Block A',
      plate: 'KA 05 IJ 3388', active: true, color: COLORS[4]
    }),
    rider('A6', 'Nikhil Jain', { x: 8, y: 0 }, { x: 5, y: 5 }, '09:00', {
      vehicle: '2W', freeSeats: 1, maxDetourKm: 2.5, rating: 4.5,
      gender: 'M', department: 'Civil', hostel: 'Hostel Block B',
      plate: 'KA 05 KL 6112', active: true, color: COLORS[5]
    }),
    rider('A7', 'Pooja Hegde', { x: 4, y: 8 }, 'City Mall', '11:00', {
      vehicle: '4W', freeSeats: 2, maxDetourKm: 1.5, rating: 4.7,
      gender: 'F', department: 'Electronics', hostel: 'Hostel Block B',
      plate: 'KA 05 MN 4407', active: true, color: COLORS[6]
    }),
    rider('A8', 'Omkar Patil', { x: 1, y: 5 }, 'Central Library', '08:45', {
      vehicle: '2W', freeSeats: 1, maxDetourKm: 1.3, rating: 4.6,
      gender: 'M', department: 'Mechanical', hostel: 'Hostel Block A',
      plate: 'KA 05 OP 8623', active: true, color: COLORS[7]
    })
  ];

  const seedRequests = [
    { id: 'Q1', name: 'Meera Iyer', pickup: 'Hostel Block A', drop: 'Metro Station', time: '08:30', seats: 1, rating: 4.9, department: 'Electronics', hostel: 'Hostel Block B', gender: 'F', preference: { vehicle: 'any', womenOnly: false }, color: '#f8fafc' },
    { id: 'Q2', name: 'Rohan Kulkarni', pickup: 'Campus Main Gate', drop: 'Tech Park', time: '09:00', seats: 1, rating: 4.6, department: 'Mechanical', hostel: 'Hostel Block A', gender: 'M', preference: { vehicle: 'any', womenOnly: false }, color: '#f8fafc' },
    { id: 'Q3', name: 'Sana Sheikh', pickup: 'Central Library', drop: 'City Mall', time: '09:10', seats: 1, rating: 4.7, department: 'Design', hostel: 'Hostel Block B', gender: 'F', preference: { vehicle: 'any', womenOnly: false }, color: '#f8fafc' },
    { id: 'Q4', name: 'Dev Patel', pickup: 'Sports Complex', drop: 'Railway Station', time: '17:30', seats: 1, rating: 3.9, department: 'Civil', hostel: 'Hostel Block A', gender: 'M', preference: { vehicle: 'any', womenOnly: false }, color: '#f8fafc' },
    { id: 'Q5', name: 'Ananya Rao', pickup: 'Hostel Block B', drop: 'City Mall', time: '11:00', seats: 1, rating: 4.5, department: 'Computer Science', hostel: 'Hostel Block B', gender: 'F', preference: { vehicle: 'any', womenOnly: false }, color: '#f8fafc' },
    { id: 'Q6', name: 'Farah Khan', pickup: 'City Hospital', drop: 'Campus Main Gate', time: '09:00', seats: 1, rating: 4.8, department: 'Electronics', hostel: 'Hostel Block A', gender: 'F', preference: { vehicle: 'any', womenOnly: false }, color: '#f8fafc' }
  ];

  /* ---------------------------------------------------------------------
     Self-test: runs every scenario through the real engine and checks
     winner, ranking, prune stage, bbox/circle behaviour and rejection
     cascade. Used by demo.html?selftest=1.
     --------------------------------------------------------------------- */
  function runSelfTests() {
    const results = [];
    scenarios.forEach((scenario) => {
      const baseConfig = Object.assign({}, scenario.config || {});
      const run = Engine.match(scenario.passenger, scenario.riders, baseConfig);
      const actualRanking = run.allRanked.map((r) => r.offerId);
      const effectiveWinner = scenario.rejectScript
        ? run.decisionQueue.filter((id) => !scenario.rejectScript.includes(id))[0] || null
        : (run.winner ? run.winner.offerId : null);
      const checks = [];
      checks.push({
        name: 'winner',
        pass: effectiveWinner === scenario.expected.winner,
        detail: `expected ${scenario.expected.winner || 'no match'}, got ${effectiveWinner || 'no match'}`
      });
      if (scenario.expected.ranking) {
        const first = actualRanking.slice(0, scenario.expected.ranking.length);
        checks.push({
          name: 'ranking',
          pass: first.join(',') === scenario.expected.ranking.join(','),
          detail: `expected [${scenario.expected.ranking.join(', ')}], got [${first.join(', ')}]`
        });
      }
      if (scenario.expected.pruned) {
        Object.keys(scenario.expected.pruned).forEach((offerId) => {
          const stage = scenario.expected.pruned[offerId];
          let actual = null;
          if (stage === 'intersection') {
            const hit = run.trace.intersections.find((x) => x.offerId === offerId);
            actual = hit && hit.eliminated && hit.reason.indexOf('search area') !== -1 ? 'intersection' : null;
          } else if (stage === 'direction') {
            const hit = run.trace.direction.find((x) => x.offerId === offerId);
            actual = hit && hit.eliminated ? 'direction' : null;
          } else if (stage === 'conditions') {
            const hit = run.trace.conditions.find((x) => x.offerId === offerId);
            actual = hit && hit.eliminated ? 'conditions' : null;
          }
          checks.push({
            name: `prune:${offerId}`,
            pass: actual === stage,
            detail: `expected ${stage}, got ${actual || 'not pruned there'}`
          });
        });
      }
      if (scenario.id === 'S08') {
        const circle = Engine.match(scenario.passenger, scenario.riders,
          Object.assign({}, baseConfig, { searchShape: 'circle' }));
        const bboxIds = run.allRanked.map((r) => r.offerId);
        const circleIds = circle.allRanked.map((r) => r.offerId);
        checks.push({
          name: 'bbox admits corner',
          pass: bboxIds.includes('R1') && !circleIds.includes('R1'),
          detail: `bbox ranked [${bboxIds.join(', ')}], circle ranked [${circleIds.join(', ')}]`
        });
        checks.push({
          name: 'circle winner',
          pass: (circle.winner ? circle.winner.offerId : null) === scenario.expected.circleWinner,
          detail: `expected ${scenario.expected.circleWinner}, got ${circle.winner ? circle.winner.offerId : 'none'}`
        });
      }
      if (scenario.rejectScript) {
        const remaining = run.decisionQueue.filter((id) => !scenario.rejectScript.includes(id));
        checks.push({
          name: 'cascade',
          pass: remaining[0] === scenario.expected.winner,
          detail: `reject ${scenario.rejectScript.join(', ')} → next ${remaining[0] || 'none'}`
        });
      }
      results.push({
        id: scenario.id,
        title: scenario.title,
        pass: checks.every((c) => c.pass),
        checks,
        stats: run.stats,
        winner: run.winner ? {
          id: run.winner.offerId,
          scoreM: run.winner.scoreM,
          detourKm: run.winner.detourKm,
          fare: run.winner.fare
        } : null
      });
    });
    return results;
  }

  const Scenarios = {
    COLORS,
    PROFILES,
    scenarios,
    seedRiders,
    seedRequests,
    runSelfTests,
    get(id) {
      return scenarios.find((s) => s.id === id) || null;
    }
  };

  global.CP = global.CP || {};
  global.CP.Scenarios = Scenarios;
  if (typeof module !== 'undefined' && module.exports) module.exports = Scenarios;
})(typeof window !== 'undefined' ? window : globalThis);

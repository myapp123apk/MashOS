// MashScript (.msh) Complete 18-Category Wordlets, Templates & Guided Lessons Catalog

export type MashScriptWordletCategory =
  | 'Window Management'
  | 'UI Elements'
  | 'Layout'
  | 'Styling'
  | 'Variables & Data'
  | 'Logic & Flow'
  | 'Events'
  | 'File System'
  | 'System Integration'
  | 'Timers & Stopwatch'
  | 'Mathematics'
  | 'Data Storage'
  | 'Animations'
  | 'Audio & Media'
  | 'Developer Tools'
  | 'Networking'
  | 'Security & Permissions'
  | 'App Lifecycle';

export const MASHSCRIPT_WORDLET_CATEGORIES: MashScriptWordletCategory[] = [
  'Window Management',
  'UI Elements',
  'Layout',
  'Styling',
  'Variables & Data',
  'Logic & Flow',
  'Events',
  'File System',
  'System Integration',
  'Timers & Stopwatch',
  'Mathematics',
  'Data Storage',
  'Animations',
  'Audio & Media',
  'Developer Tools',
  'Networking',
  'Security & Permissions',
  'App Lifecycle'
];

export interface MashScriptWordlet {
  category: MashScriptWordletCategory;
  label: string;
  syntax: string;
  code: string;
  description: string;
}

export interface MashScriptLesson {
  id: string;
  title: string;
  subtitle: string;
  level: string;
  minutes: string;
  summary: string;
  tips: string[];
  code: string;
}

export const MASHSCRIPT_HELLO_WORLD_EXAMPLE = `create window "Hello MashOS"
set window size 460 320
set padding 22
set count = 0

add heading "Welcome to MashScript" id greeting
set heading color #38bdf8

add text "Click the button below to increase the counter."
add metric "Total Clicks" "{count}" id clickMetric

start row
  add button "Say Hello" id helloBtn
  set helloBtn bg #0284c7
  on click
    increase count
    set greeting text "Hello from MashOS!"
    notify "MashScript" "Clicked {count} time(s)"
    sound click
    bounce element clickMetric
  end

  add button "Reset" id resetBtn
  set resetBtn bg #334155
  on click
    set count = 0
    set greeting text "Welcome to MashScript"
    sound open
  end
end row`;

export const MASHSCRIPT_TEMPLATES: Record<string, { name: string; title: string; description: string; code: string }> = {
  hello: {
    name: 'HelloWorld.msh',
    title: 'Hello World',
    description: 'Window, heading, live metric counter, and buttons',
    code: `# MashScript Hello World App
create window "Hello MashOS"
set window size 460 340
set padding 22
set count = 0

add heading "Welcome to MashScript!" id greeting
set heading color #38bdf8

add text "You have clicked the button {count} time(s)." id counter
set counter color #cbd5e1

add metric "Clicks" "{count}" id clickMetric

start row
  add button "Say Hello" id helloBtn
  set helloBtn bg #0284c7
  on click
    increase count
    set counter text "You have clicked the button {count} time(s)."
    set greeting text "Hello from MashOS!"
    notify "MashScript" "Button clicked ({count})"
    sound click
  end

  add button "Reset" id resetBtn
  set resetBtn bg #334155
  on click
    set count = 0
    set greeting text "Welcome to MashScript!"
    set counter text "You have clicked the button {count} time(s)."
    sound open
  end
end row
`
  },
  settings: {
    name: 'QuickSettings.msh',
    title: 'Settings & Files',
    description: 'Inputs, dropdown, slider, toggle, and saving to Files',
    code: `# MashScript Settings + File Saving Example
create window "Settings"
set window size 520 500
set padding 20
set username = "Creator"
set alerts = true
set themeChoice = "Sky"
set volume = 70

add heading "My Preferences"
add text "Profile Name"
set text size 12
set text color #94a3b8
add input "Type your name..." id username value "Creator"

start grid 2
  add dropdown "Sky, Emerald, Amber, Rose" id themeChoice
  add colorpicker value "#38bdf8" id accent
end grid

add slider min 0 max 100 value 70 label "Volume" id volume
add toggle "Enable Notifications" id alerts value true

add card "Live Preview"
  add text "Hello {username} · Theme: {themeChoice} · Volume: {volume}%" id preview
  set preview color #38bdf8
  add progress {volume} max 100 id volBar
end card

start row
  add button "Save Preferences" on click
    save file "preferences.txt" "Name: {username} | Theme: {themeChoice} | Volume: {volume} | Alerts: {alerts}"
    if alerts == true
      notify "Settings Saved" "Saved preferences for {username}"
    end
    sound success
  end

  add button "Load Saved" on click
    read file "preferences.txt" into loadedText
    set preview text "Saved file: {loadedText}"
    sound open
  end
end row
`
  },
  timer: {
    name: 'FocusCounter.msh',
    title: 'Focus Timer & Tasks',
    description: 'Repeating timer, progress bar, and live task list',
    code: `# MashScript Timer & Checklist App
create window "Focus Counter"
set window size 480 460
set padding 20
set seconds = 0
set goal = 60
set running = false

start card "Session"
  add metric "Elapsed Time" "{seconds}s" id clockMetric
  add progress {seconds} max {goal} id sessionBar
  start row
    add button "Start" on click
      set running = true
      sound open
    end
    add button "Pause" on click
      set running = false
      sound click
    end
    add button "Reset" on click
      set running = false
      set seconds = 0
      sound close
    end
  end row
end card

every 1000 ms
  if running == true
    increase seconds
  end
end

add divider
add subheading "Quick Tasks"
start row
  add input "Add a task..." id newTask
  add button "Add" on click
    if newTask != ""
      add item "{newTask}" to tasks
      clear newTask
      sound click
    end
  end
end row
add list items "Plan app, Write MashScript, Run & share" id tasks
`
  },
  dashboard: {
    name: 'HabitBoard.msh',
    title: 'Daily Habit Board',
    description: 'Grid metrics, checkboxes, quote card, and alert banner',
    code: `# MashScript Daily Habit Board
create window "Daily Habits"
set window size 540 480
set padding 20
set water = 4
set steps = 5200

add heading "Today Overview"
add clock
add date

start grid 2
  add metric "Water Glasses" "{water} / 8"
  add metric "Steps Walked" "{steps}"
end grid

add card "Quick Check-in"
  add checkbox "Morning stretch" id stretch value true
  add checkbox "Read 20 pages" id reading value false
  add checkbox "Deep focus session" id focus value false
end card

start row
  add button "+1 Glass Water" on click
    increase water
    sound click
    if water >= 8
      notify "Hydration Goal" "You reached 8 glasses today!"
    end
  end
  add button "+500 Steps" on click
    add 500 to steps
    sound click
  end
end row

add quote "Small daily steps build extraordinary results."
add alert "Tip: Check items and tap buttons to update live metrics." tone info
`
  },
  calculator: {
    name: 'TipCalculator.msh',
    title: 'Tip & Split Tool',
    description: 'Number inputs, sliders, live math formulas, and copy button',
    code: `# MashScript Tip & Bill Splitter
create window "Tip & Split"
set window size 460 410
set padding 22
set bill = 60
set tipPct = 15
set people = 2
set total = 69
set perPerson = 34.5

add heading "Bill Splitter"
add number "Bill amount" min 0 max 10000 value 60 id bill
add slider min 0 max 40 value 15 label "Tip Percent" id tipPct
add counter value 2 id people

add button "Calculate Split" on click
  set tipAmt = bill * tipPct / 100
  set total = round((bill + tipAmt) * 100) / 100
  if people < 1
    set people = 1
  end
  set perPerson = round((total / people) * 100) / 100
  sound click
end

start grid 2
  add metric "Total Bill" "$ {total}"
  add metric "Per Person" "$ {perPerson}"
end grid

add button "Copy Result" on click
  copy "Total: {total} | Each: {perPerson}"
  toast "Copied split summary!"
end
`
  },
  profile: {
    name: 'CreatorCard.msh',
    title: 'Creator Profile Card',
    description: 'Avatar, badge, star rating, link, and copy handle',
    code: `# MashScript Creator Profile Card
create window "Creator Profile"
set window size 440 430
set padding 22

add card "MashOS Builder"
  start row
    add avatar "Alex Rivera"
    start column
      add subheading "Alex Rivera"
      add badge "App Creator"
    end column
  end row
  add text "Building clean, beginner-friendly tools inside MashOS using MashScript."
  add divider
  add rating max 5 value 5 id profileRating
  add link "Visit MashOS Docs" "https://mashos.local"
end card

add button "Say Hi" on click
  notify "Profile" "Thanks for rating {profileRating} stars!"
  sound success
end
`
  },
  analytics: {
    name: 'AnalyticsSuite.msh',
    title: 'Analytics & Storage Lab',
    description: 'Charts, tabs, tables, collections, functions, and animations',
    code: `# MashScript Analytics Suite
set app name "Analytics Lab"
set app version "2.0.0"
set app author "MashOS"
define permission "storage"

create window "Analytics Lab"
set window size 600 540
set padding 20
set gap 12

set view = "Overview"
set scores = "18, 32, 27, 45, 58, 62"
set days = "Mon, Tue, Wed, Thu, Fri, Sat"

add heading "MashScript Analytics" id titleEl
set titleEl gradient "linear-gradient(90deg, #38bdf8, #34d399)"

add tabs "Overview, Data Table, Settings" id view
add chart "Weekly Activity" values "{scores}" labels "{days}" type bar id mainChart

function boostSummary
  calculate average of "18, 32, 27, 45, 58, 62" into avgScore
  calculate percentage 45 of 62 into peakPct
  set statusText text "Avg: {avgScore} | Peak Share: {peakPct}%"
  bounce element mainChart
end

add text "Click Refresh to run the function." id statusText
add table "Metric | Current | Goal;Active Users | 124 | 200;Tasks Done | 48 | 50" id metricsTable

start row
  add button "Refresh Metrics" on click
    call function boostSummary
    sound success
  end
  add button "Save Snapshot" on click
    save data "lastView" "{view}"
    toast "Snapshot saved!"
    sound click
  end
  add button "Restore" on click
    load data "lastView" into restored
    set statusText text "Restored view: {restored}"
  end
end row
`
  }
};

export const MASHSCRIPT_WORDLETS: MashScriptWordlet[] = [
  // 1. Window Management
  { category: 'Window Management', label: 'Create Window', syntax: 'create window "Title"', code: 'create window "My App"', description: 'Opens a MashOS window with your chosen title' },
  { category: 'Window Management', label: 'Close Window', syntax: 'close window', code: 'close window', description: 'Closes the current app window' },
  { category: 'Window Management', label: 'Open Window', syntax: 'open window "Title"', code: 'open window "Workspace"', description: 'Ensures the app window is open and visible' },
  { category: 'Window Management', label: 'Minimize / Maximize / Restore', syntax: 'minimize window', code: 'minimize window\nmaximize window\nrestore window', description: 'Minimizes, maximizes, or restores the window' },
  { category: 'Window Management', label: 'Resize / Move Window', syntax: 'resize window 520 380', code: 'resize window 520 380\nmove window 120 80', description: 'Changes window dimensions or screen position' },
  { category: 'Window Management', label: 'Window Title & Icon', syntax: 'set window title "Name"', code: 'set window title "Studio"\nset window icon "sparkles"', description: 'Updates window header title or icon' },
  { category: 'Window Management', label: 'Window Size & Position', syntax: 'set window size 500 360', code: 'set window size 500 360\nset window position 140 90', description: 'Sets initial or live window size and position' },
  { category: 'Window Management', label: 'Background & Opacity', syntax: 'set window background #0f172a', code: 'set window background #0f172a\nset window opacity 0.95', description: 'Controls window canvas background and transparency' },
  { category: 'Window Management', label: 'Resizable / Draggable / Fullscreen', syntax: 'set window resizable true', code: 'set window resizable true\nset window draggable true\nset window fullscreen false', description: 'Toggles window drag, resize, and fullscreen modes' },
  { category: 'Window Management', label: 'Focus & Center Window', syntax: 'center window', code: 'focus window\ncenter window', description: 'Brings the window to front and centers it on screen' },

  // 2. UI Elements
  { category: 'UI Elements', label: 'Heading & Paragraph', syntax: 'add heading "Title"', code: 'add heading "Welcome"\nadd paragraph "Built with MashScript."', description: 'Adds main titles and body paragraphs' },
  { category: 'UI Elements', label: 'Text, Subheading, Quote, Code', syntax: 'add text "Hello"', code: 'add subheading "Details"\nadd text "Hello {name}"\nadd quote "Keep creating."\nadd code "set x = 42"', description: 'Rich typography and code display elements' },
  { category: 'UI Elements', label: 'Button', syntax: 'add button "Go" on click ... end', code: 'add button "Click Me" on click\n  notify "Hi" "Clicked!"\n  sound click\nend', description: 'Interactive action button with event block' },
  { category: 'UI Elements', label: 'Inputs & Textarea', syntax: 'add input "Hint" id var', code: 'add input "Name..." id name\nadd password input "PIN..." id pin\nadd textarea "Notes..." id notes', description: 'Single-line, password, and multi-line text inputs' },
  { category: 'UI Elements', label: 'Checkbox, Toggle & Radio', syntax: 'add radio button "A, B" id choice', code: 'add checkbox "Done" id done value false\nadd toggle "Alerts" id alerts value true\nadd radio button "Small, Medium, Large" id size', description: 'Boolean switches and radio choice groups' },
  { category: 'UI Elements', label: 'Dropdown & List', syntax: 'add dropdown "A, B" id pick', code: 'add dropdown "Red, Blue, Green" id color\nadd list items "One, Two, Three" id tasks', description: 'Selectable dropdown menus and item lists' },
  { category: 'UI Elements', label: 'Image, Audio & Video', syntax: 'add audio "https://..." id player', code: 'add image "https://example.com/pic.png" caption "Preview"\nadd audio "https://example.com/track.mp3" id track\nadd video "https://example.com/clip.mp4" id clip', description: 'Displays images and playable audio/video elements' },
  { category: 'UI Elements', label: 'Progress, Slider & Spinner', syntax: 'add loading spinner "Working..."', code: 'add progress 60 max 100 id bar\nadd slider min 0 max 100 value 50 label "Level" id lvl\nadd loading spinner "Syncing..."', description: 'Progress indicators, range sliders, and spinners' },
  { category: 'UI Elements', label: 'Table & Chart', syntax: 'add table "Col1 | Col2;A | B"', code: 'add table "Name | Score;Alex | 95;Sam | 88"\nadd chart "Sales" values "10, 25, 18, 40" labels "Q1, Q2, Q3, Q4" type bar', description: 'Structured data table and SVG bar/line chart' },
  { category: 'UI Elements', label: 'Tabs, Accordion & Modal', syntax: 'add tabs "Home, Settings" id tab', code: 'add tabs "Home, Stats, About" id activeTab\nadd accordion "FAQ" "MashScript runs natively in MashOS."\nadd modal "Info" "Saved successfully!" id infoModal', description: 'Navigation tabs, expandable accordions, and dialogs' },
  { category: 'UI Elements', label: 'Menu, Search, Pagination & Breadcrumb', syntax: 'add search bar "Search..." id q', code: 'add menu "File, Edit, View"\nadd search bar "Find item..." id query\nadd pagination total 5 current 1 id page\nadd breadcrumb "Home, Docs, Guide"', description: 'Navigation and discovery controls' },
  { category: 'UI Elements', label: 'Badge, Icon, Link, Tooltip & Avatar', syntax: 'add icon "sparkles" size 20', code: 'add badge "Beta"\nadd icon "sparkles" size 20\nadd link "Docs" "https://example.com"\nadd tooltip "Hover info" text "Helpful tip!"\nadd avatar "Alex Rivera"', description: 'Compact visual indicators and helpers' },
  { category: 'UI Elements', label: 'Date, Color & File Pickers', syntax: 'add file picker id upload', code: 'add date picker id dueDate\nadd color picker value "#38bdf8" id accent\nadd file picker id chosenFile', description: 'Pickers for dates, hex colors, and local files' },
  { category: 'UI Elements', label: 'Inline Notification Banner', syntax: 'add notification "Saved!" tone success', code: 'add notification "All changes saved." tone success', description: 'Displays an inline alert/notification banner inside the app' },

  // 3. Layout
  { category: 'Layout', label: 'Row / Column / Grid', syntax: 'start row ... end row', code: 'start row\n  add button "Back"\n  add button "Next"\nend row\nstart grid 2\n  add metric "A" "1"\n  add metric "B" "2"\nend grid', description: 'Organizes elements horizontally, vertically, or in columns' },
  { category: 'Layout', label: 'Group Elements & Card', syntax: 'group elements ... end', code: 'group elements "Details"\n  add text "Grouped cleanly."\nend', description: 'Groups related UI elements in a container' },
  { category: 'Layout', label: 'Gap, Padding & Margin', syntax: 'set margin 12', code: 'set gap 12\nset padding 20\nset margin 8', description: 'Controls spacing around and between elements' },
  { category: 'Layout', label: 'Width, Height & Alignment', syntax: 'set width full', code: 'set width 300\nset height 120\nset alignment center', description: 'Controls sizing and alignment of elements' },
  { category: 'Layout', label: 'Center, Position & Order', syntax: 'center element hero', code: 'center element hero\nset element order hero 1\nset position hero relative', description: 'Centers, orders, and positions elements' },
  { category: 'Layout', label: 'Show, Hide, Remove & Visibility', syntax: 'hide element info', code: 'hide element info\nshow element info\nset element visibility info visible\nremove element tempBox', description: 'Controls element presence and visibility' },
  { category: 'Layout', label: 'Move Element', syntax: 'move element badge1 to card1', code: 'move element badge1 to card1', description: 'Reparents an element into another container' },

  // 4. Styling
  { category: 'Styling', label: 'Color, Background & Gradient', syntax: 'set title gradient "linear-gradient(...)"', code: 'set color #f8fafc\nset background #1e293b\nset gradient "linear-gradient(90deg, #38bdf8, #a78bfa)"', description: 'Applies solid colors and gradients' },
  { category: 'Styling', label: 'Font, Size & Text Decoration', syntax: 'set font size 20', code: 'set font "monospace"\nset font size 20\nset bold true\nset italic false\nset underline true', description: 'Styles typography family, size, weight, and underline' },
  { category: 'Styling', label: 'Border, Radius & Shadow', syntax: 'set border radius 12', code: 'set border "1px solid #334155"\nset border color #38bdf8\nset border radius 12\nset shadow "0 8px 24px rgba(0,0,0,0.4)"', description: 'Adds clean borders, rounded corners, and depth shadows' },
  { category: 'Styling', label: 'Opacity, Blur, Transparency & Rotation', syntax: 'set rotation 5', code: 'set opacity 0.9\nset blur 4\nset transparency 0.1\nset rotation 5', description: 'Applies visual filter effects and transforms' },
  { category: 'Styling', label: 'Theme, Hover & Focus Effects', syntax: 'set theme dark', code: 'set theme dark\nset hover effect scale\nset focus effect glow', description: 'Sets theme preset and interactive hover/focus states' },
  { category: 'Styling', label: 'Element Size & Spacing', syntax: 'set element size btn 180 42', code: 'set element size btn 180 42\nset element spacing card1 14', description: 'Targets explicit size and inner spacing on any element' },

  // 5. Variables & Data
  { category: 'Variables & Data', label: 'Typed Variables & Constants', syntax: 'set number score = 10', code: 'set number score = 10\nset text variable name = "Alex"\nset boolean ready = true\nset constant PI = 3.14159', description: 'Declares typed variables and read-only constants' },
  { category: 'Variables & Data', label: 'Lists & Objects', syntax: 'set list items = "a, b, c"', code: 'set list items = "apple, banana, cherry"\nset object user = "{\\"name\\":\\"Alex\\",\\"lvl\\":3}"', description: 'Stores arrays and structured JSON objects' },
  { category: 'Variables & Data', label: 'Change, Get, Check, Clear & Delete', syntax: 'change variable score to 25', code: 'change variable score to 25\nget variable score into copyScore\ncheck variable score into exists\nclear variable name\ndelete variable temp', description: 'Full variable lifecycle management' },
  { category: 'Variables & Data', label: 'Combine & Convert Values', syntax: 'combine text "Hi " name into msg', code: 'combine text "Hello " name into greeting\nconvert text "42" to number into num\nconvert number 42 to text into str', description: 'Joins text and converts between strings and numbers' },

  // 6. Logic & Flow
  { category: 'Logic & Flow', label: 'If / Else If / Else', syntax: 'if x > 10 ... else if x > 5 ... else ... end', code: 'set score = 7\nif score >= 10\n  add text "High!"\nelse if score >= 5\n  add text "Good!"\nelse\n  add text "Keep going!"\nend', description: 'Multi-branch conditional logic' },
  { category: 'Logic & Flow', label: 'Repeat, Repeat While & For Each', syntax: 'for each item in list ... end', code: 'set n = 0\nrepeat while n < 3\n  increase n\n  add badge "Step {n}"\nend\nset list tags = "One, Two"\nfor each t in tags\n  add text "{t}"\nend', description: 'Bounded loops with break and continue support' },
  { category: 'Logic & Flow', label: 'Break & Continue', syntax: 'break / continue', code: 'repeat 5 times\n  if _index == 3\n    break\n  end\n  add badge "Loop {_index}"\nend', description: 'Controls loop iteration early' },
  { category: 'Logic & Flow', label: 'Functions, Call & Return', syntax: 'function greet(name) ... end', code: 'function addBonus(val)\n  return val + 10\nend\ncall function addBonus(5) into result\nadd text "Result: {result}"', description: 'Reusable functions with parameters and return values' },
  { category: 'Logic & Flow', label: 'Compare, Check & Calculate', syntax: 'calculate expression "2 + 3 * 4" into ans', code: 'compare values 10 and 5 into cmp\ncheck condition "10 > 5" into ok\ncalculate expression "2 + 3 * 4" into ans\nadd text "Answer: {ans}"', description: 'Evaluates comparisons, conditions, and expressions' },
  { category: 'Logic & Flow', label: 'Try / Catch & Handle Error', syntax: 'try ... catch err ... end', code: 'try\n  parse JSON "invalid" into obj\ncatch err\n  add alert "Caught: {err}" tone warning\nend', description: 'Gracefully catches runtime errors' },
  { category: 'Logic & Flow', label: 'Wait & Stop', syntax: 'wait 500 ms', code: 'wait 500 ms\nstop', description: 'Pauses or exits the current execution block' },

  // 7. Events
  { category: 'Events', label: 'Click, Double Click & Hover', syntax: 'on double click ... end', code: 'add button "Try Me" id demoBtn\non click\n  toast "Clicked!"\nend\non double click\n  toast "Double clicked!"\nend\non hover\n  log "Hovered!"\nend', description: 'Responds to mouse click, double-click, and hover' },
  { category: 'Events', label: 'Change, Input, Submit & Selection', syntax: 'on input ... end', code: 'add input "Type..." id box\non input\n  log "Typing: {box}"\nend\non submit\n  toast "Submitted {box}"\nend', description: 'Reacts to form typing, submission, and selection changes' },
  { category: 'Events', label: 'Focus, Blur & Keys', syntax: 'on key press ... end', code: 'add input "Press a key..." id keyBox\non focus\n  log "Focused"\nend\non blur\n  log "Blurred"\nend\non key press\n  log "Key pressed"\nend', description: 'Handles keyboard and focus events' },
  { category: 'Events', label: 'Drag, Drop & Scroll', syntax: 'on scroll ... end', code: 'add card "Scroll Box" id sc\n  add text "Drag or scroll here"\nend card\non drag\n  log "Dragging"\nend\non drop\n  log "Dropped"\nend\non scroll\n  log "Scrolled"\nend', description: 'Handles drag, drop, and scroll interactions' },
  { category: 'Events', label: 'Window Open, Close & Timer Events', syntax: 'on window open ... end', code: 'on window open\n  log "Window ready"\nend\non window close\n  log "Closing"\nend\non timer\n  log "Timer tick"\nend', description: 'Responds to window lifecycle and timer ticks' },

  // 8. File System
  { category: 'File System', label: 'Save & Read File', syntax: 'save file "a.txt" "Hi"', code: 'save file "note.txt" "Hello MashOS"\nread file "note.txt" into text\nadd text "{text}"', description: 'Saves and reads sandboxed files inside Home/Documents/MashScript' },
  { category: 'File System', label: 'Rename, Copy, Move & Delete', syntax: 'copy file "a.txt" to "b.txt"', code: 'copy file "note.txt" to "backup.txt"\nrename file "backup.txt" to "old.txt"\nmove file "old.txt" to "Archive"\ndelete file "old.txt"', description: 'Manages files safely inside the MashScript sandbox' },
  { category: 'File System', label: 'Folders & Existence Check', syntax: 'create folder "Archive"', code: 'create folder "Archive"\ncheck file exists "note.txt" into found\nlist files into fileList\nlist folders into folderList', description: 'Creates folders, checks existence, and lists directory entries' },
  { category: 'File System', label: 'File Info, Size & Name', syntax: 'get file size "note.txt" into sz', code: 'get file information "note.txt" into info\nget file size "note.txt" into sz\nget file name "Archive/note.txt" into nm', description: 'Reads metadata for files inside the sandbox' },
  { category: 'File System', label: 'Export & Import File', syntax: 'export file "note.txt"', code: 'export file "note.txt"\nimport file into importedText', description: 'Downloads or imports plain text files via the browser' },

  // 9. System Integration
  { category: 'System Integration', label: 'Notify & Dialogs', syntax: 'show confirmation "Title" "Sure?" into ok', code: 'notify "MashOS" "Ready!"\nshow alert "Notice" "All set!"\nshow dialog "Name" "Enter your name:" into reply\nshow confirmation "Confirm" "Proceed?" into yes', description: 'Shows MashOS notifications, alerts, prompts, and confirmations' },
  { category: 'System Integration', label: 'Sound & Apps', syntax: 'open app "notes"', code: 'play sound success\nstop sound\nopen app "notes"\nopen settings\nopen notification center', description: 'Plays sounds and launches MashOS apps or system panels' },
  { category: 'System Integration', label: 'System Info, Theme & Battery', syntax: 'get system information into info', code: 'get system theme into sysTheme\nget screen size into screenSize\nget current time into nowTime\nget battery status into battery\nget system information into info\nget app information into appInfo', description: 'Queries live MashOS environment info' },
  { category: 'System Integration', label: 'Set Wallpaper (Permission)', syntax: 'set wallpaper "https://..."', code: 'request permission "wallpaper" into ok\nif ok == true\n  set wallpaper "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1600"\nend', description: 'Changes wallpaper safely after permission approval' },

  // 10. Timers & Stopwatch
  { category: 'Timers & Stopwatch', label: 'Every / After / Wait', syntax: 'every 1000 ms ... end', code: 'every 1000 ms\n  increase ticks\nend\nafter 2 seconds\n  toast "Done!"\nend', description: 'Runs repeating or delayed code blocks automatically' },
  { category: 'Timers & Stopwatch', label: 'Start / Pause / Resume / Stop Timer', syntax: 'pause timer', code: 'start timer\npause timer\nresume timer\nstop timer', description: 'Controls active session timers cleanly' },
  { category: 'Timers & Stopwatch', label: 'Stopwatch & Elapsed Time', syntax: 'get elapsed time into elapsed', code: 'start stopwatch\nget elapsed time into elapsed\nstop stopwatch\nget current time into clockStr', description: 'Measures elapsed milliseconds with a built-in stopwatch' },

  // 11. Mathematics
  { category: 'Mathematics', label: 'Basic Arithmetic', syntax: 'add 5 to x', code: 'set x = 10\nadd 5 to x\nsubtract 3 from x\nmultiply x by 2\ndivide x by 4\nmodulo x by 3', description: 'Plain-English add, subtract, multiply, divide, and modulo' },
  { category: 'Mathematics', label: 'Rounding & Absolute', syntax: 'round 3.6 into r', code: 'round 3.6 into r\nfloor 3.9 into f\nceiling 3.1 into c\nabsolute value -12 into a', description: 'Rounding helpers and absolute value' },
  { category: 'Mathematics', label: 'Random, Min & Max', syntax: 'random number 1 100 into roll', code: 'random number 1 100 into roll\nminimum 12 8 into lo\nmaximum 12 8 into hi', description: 'Generates random integers and bounds values' },
  { category: 'Mathematics', label: 'Percentage, Average, Sqrt & Power', syntax: 'calculate square root 81 into root', code: 'calculate percentage 25 of 200 into pct\ncalculate average of "10, 20, 30" into avg\ncalculate square root 81 into root\ncalculate power 2 8 into pwr', description: 'Higher-level math helpers for charts and calculators' },

  // 12. Data Storage
  { category: 'Data Storage', label: 'Save, Load, Update, Delete & Clear Data', syntax: 'save data "key" "value"', code: 'save data "username" "Alex"\nload data "username" into user\nupdate data "username" "Sam"\ndelete data "temp"\nclear data', description: 'Persists key-value data locally per app' },
  { category: 'Data Storage', label: 'Collections CRUD & Query', syntax: 'add item "Task" to collection "todos"', code: 'create collection "todos"\nadd item "Buy milk" to collection "todos"\nfind item "milk" in collection "todos" into found\nfilter items "Buy" in collection "todos" into hits\nsort items in collection "todos" asc\ncount items in collection "todos" into total\nremove item "Buy milk" from collection "todos"', description: 'Full local JSON collection storage with sort, filter, and count' },
  { category: 'Data Storage', label: 'App Settings & Export/Import', syntax: 'store app settings "theme" "dark"', code: 'store app settings "theme" "dark"\nload app settings "theme" into myTheme\nexport data into backupJson\nimport data backupJson', description: 'Stores per-app preferences and exports JSON backups' },
  { category: 'Data Storage', label: 'JSON Parse & Create', syntax: 'parse JSON str into obj', code: 'create JSON "name=Alex,score=99" into jsonStr\nparse JSON jsonStr into obj\nadd text "{jsonStr}"', description: 'Builds and parses JSON safely' },

  // 13. Animations
  { category: 'Animations', label: 'Fade & Slide', syntax: 'fade in element hero', code: 'fade in element hero\nfade out element hero\nslide in element hero\nslide out element hero', description: 'Smooth Web Animations API fade and slide transitions' },
  { category: 'Animations', label: 'Scale, Rotate, Bounce & Shake', syntax: 'bounce element card1', code: 'scale element card1 1.05\nrotate element card1 360\nbounce element card1\nshake element card1', description: 'Playful feedback animations on any element id' },
  { category: 'Animations', label: 'Timing, Loading & Stop', syntax: 'set animation duration card1 500', code: 'set transition card1 "all 300ms ease"\nset animation duration card1 500\nset animation delay card1 100\nset loading animation card1 true\nstop animation card1', description: 'Fine-tune transition curves, timing, and loading pulse' },

  // 14. Audio & Media
  { category: 'Audio & Media', label: 'Audio Controls', syntax: 'play audio track', code: 'play audio track\npause audio track\nresume audio track\nstop audio track\nset volume track 80', description: 'Controls embedded or URL audio playback' },
  { category: 'Audio & Media', label: 'Video & Sound Effects', syntax: 'play sound effect success', code: 'play sound effect success\nplay video clip\npause video clip\nstop video clip\nset playback speed clip 1.5\nget media duration clip into dur', description: 'Controls video elements, speed, duration, and OS SFX' },

  // 15. Developer Tools
  { category: 'Developer Tools', label: 'Log, Debug, Print & Console', syntax: 'debug "State"', code: 'log "Started"\ndebug "Checking count: {count}"\nprint "Output ready"\nshow warning "Low space"\nshow error "Failed"\nclear console\ninspect variable count', description: 'Outputs structured messages to the runtime console' },
  { category: 'Developer Tools', label: 'App Metadata & Validation', syntax: 'set app name "My Tool"', code: 'set app name "My Tool"\nset app version "1.2.0"\nset app author "Creator"\nset app icon "rocket"\nset app description "Helpful utility"\nget app version into ver\nvalidate app into report', description: 'Defines metadata and validates your script' },
  { category: 'Developer Tools', label: 'Modules & Reusable Components', syntax: 'define component cardBox ... end', code: 'define component badgeRow\n  add badge "Reusable"\nend\nuse component badgeRow\nexport module "helpers"\nimport module "helpers"', description: 'Organizes repeated UI and in-sandbox modules' },

  // 16. Networking
  { category: 'Networking', label: 'GET / POST / Fetch Requests', syntax: 'get request "https://..." into res', code: 'set request timeout 5000\ncheck connection status into online\nget request "https://api.github.com" into res\nparse response res into data', description: 'Permission-controlled HTTP requests with timeout handling' },

  // 17. Security & Permissions
  { category: 'Security & Permissions', label: 'Permissions Management', syntax: 'request permission "network" into ok', code: 'define app permissions "files, network"\nrequest permission "network" into allowed\ncheck permission "network" into hasNet\nrevoke permission "wallpaper"', description: 'Explicitly declares, requests, checks, and revokes permissions' },
  { category: 'Security & Permissions', label: 'Validate, Sanitize & Identity', syntax: 'sanitize text rawInput into clean', code: 'validate input email email rule into isValid\nsanitize text userNote into safeNote\ncheck app identity into identity\naccess sandbox into sandboxPath', description: 'Protects inputs and inspects sandbox identity' },

  // 18. App Lifecycle
  { category: 'App Lifecycle', label: 'App Lifecycle Hooks', syntax: 'on app start ... end', code: 'on app start\n  restore app state\nend\non app pause\n  save app state\nend\non app resume\n  log "Resumed"\nend\non app focus\n  log "Focused"\nend\non app background\n  save app state\nend\non app close\n  save app state\nend', description: 'Hooks into MashOS app launch, pause, resume, focus, and close' },
  { category: 'App Lifecycle', label: 'Save / Restore State & Restart', syntax: 'save app state', code: 'save app state\nrestore app state\nrestart app', description: 'Persists all variables across restarts and reloads cleanly' }
];

export const MASHSCRIPT_LESSONS: MashScriptLesson[] = [
  {
    id: 'first-window',
    title: '01. Your First Window',
    subtitle: 'Create a window with clean lines or slashes',
    level: 'Beginner',
    minutes: '2 min',
    summary: 'Every MashScript app reads like plain English. You can put one instruction per line using Enter, or chain commands with " / " on a single line.',
    tips: [
      'Lines starting with # or // are comments for notes and reminders.',
      'Math division like 10 / 2 works cleanly alongside slash-separated commands.',
      'Use quotes around text with spaces, like "Hello MashOS".'
    ],
    code: `# My first MashScript window
create window "My First App"
set window size 460 300
set padding 22

add heading "Hello MashOS!"
set heading color #38bdf8
add text "Built with one simple language."
add badge "Ready"`
  },
  {
    id: 'buttons-vars',
    title: '02. Buttons & Variables',
    subtitle: 'React to clicks and update live numbers',
    level: 'Beginner',
    minutes: '3 min',
    summary: 'Variables remember values like scores or names. Wrap any variable name in {braces} inside text to update it automatically on screen.',
    tips: [
      'Use increase count or set count = count + 1 to update numbers.',
      'Close every on click, function, or if block with end on its own line.',
      'Group buttons side by side using start row and end row.'
    ],
    code: `create window "Click Counter"
set window size 440 310
set padding 22
set count = 0

add metric "Total Clicks" "{count}" id total

start row
  add button "+1 Click" on click
    increase count
    sound click
    bounce element total
  end

  add button "Reset" on click
    set count = 0
    sound open
  end
end row`
  },
  {
    id: 'forms-controls',
    title: '03. Forms & Smart Controls',
    subtitle: 'Inputs, sliders, dropdowns, toggles, and ratings',
    level: 'Easy',
    minutes: '4 min',
    summary: 'Give any control an id and MashScript automatically keeps a matching variable in sync whenever the user types, slides, or selects.',
    tips: [
      'add input "Name..." id user updates {user} on every keystroke.',
      'Use start grid 2 ... end grid to arrange controls cleanly in columns.',
      'Use add card "Title" ... end card to group related fields.'
    ],
    code: `create window "Feedback Form"
set window size 500 440
set padding 20
set name = "Friend"
set mood = "Happy"
set rating = 5

add card "Tell Us More"
  add input "Your name..." id name value "Friend"
  add dropdown "Happy, Excited, Curious" id mood
  add rating max 5 value 5 id rating
end card

add alert "Hi {name}! You feel {mood} ({rating}/5)." tone success`
  },
  {
    id: 'logic-loops',
    title: '04. Logic, Random & Loops',
    subtitle: 'Make decisions with if / else if and repeat while',
    level: 'Easy',
    minutes: '3 min',
    summary: 'Use if / else if / else to branch, for each to walk through lists, and repeat while for flexible loops with built-in safety limits.',
    tips: [
      'Use try ... catch err ... end to safely handle runtime errors.',
      'Use break and continue inside loops to skip or stop early.',
      'Functions with return let you reuse logic across buttons.'
    ],
    code: `create window "Lucky Roller"
set window size 460 350
set padding 22
set dice = 1
set status = "Tap Roll to play"

add metric "Dice Roll" "{dice}" id diceCard
add text "{status}" id statusText

add button "Roll Dice" on click
  random number 1 6 into dice
  if dice == 6
    set status = "Jackpot! You rolled a 6!"
    bounce element diceCard
    sound success
  else if dice >= 4
    set status = "Nice roll: {dice}!"
    sound click
  else
    set status = "You rolled {dice}. Try again!"
    sound click
  end
  set statusText text "{status}"
end`
  },
  {
    id: 'timers-files',
    title: '05. Timers & Saving Files',
    subtitle: 'Run live timers and store data in MashOS Files',
    level: 'Intermediate',
    minutes: '4 min',
    summary: 'Save, rename, copy, list, and reload files safely inside Home/Documents/MashScript and measure time with timers and stopwatches.',
    tips: [
      'Files saved by MashScript are always sandboxed in Home/Documents/MashScript.',
      'Click Run Live to test your file inside a real MashOS window.',
      'Timers automatically stop when you close the app window.'
    ],
    code: `create window "Quick Memo Saver"
set window size 480 390
set padding 20
set memo = "Hello MashOS"

add heading "Saved Memo"
add textarea "Write your memo..." id memo value "Hello MashOS"

start row
  add button "Save Memo" on click
    save file "memo.txt" "{memo}"
    notify "Saved" "Stored in Documents/MashScript/memo.txt"
    sound success
  end
  add button "Load Memo" on click
    read file "memo.txt" into memo
    sound open
  end
end row`
  },
  {
    id: 'data-charts',
    title: '06. Functions, Storage & Charts',
    subtitle: 'Reusable functions, collections, tables, and charts',
    level: 'Intermediate',
    minutes: '4 min',
    summary: 'Build real mini-apps with persistent local collections, live SVG charts, structured tables, and reusable functions.',
    tips: [
      'Use save data / load data for simple key-value persistence.',
      'Use collections to add, find, filter, sort, and count items.',
      'Combine tabs, tables, and charts to create dashboards in pure .msh.'
    ],
    code: `create window "Score Tracker"
set window size 520 460
set padding 20
set vals = "20, 45, 38, 70"
set lbls = "Week 1, Week 2, Week 3, Week 4"

function summarize
  calculate average of "{vals}" into avg
  set note text "Average score: {avg}"
  fade in element note
end

add heading "Progress Overview"
add chart "Weekly Score" values "{vals}" labels "{lbls}" type line
add text "Tap Calculate to see your average." id note
add button "Calculate" on click
  call function summarize
  sound success
end`
  },
  {
    id: 'permissions-lifecycle',
    title: '07. Permissions & App Lifecycle',
    subtitle: 'Stay secure with permissions and save state automatically',
    level: 'Intermediate',
    minutes: '3 min',
    summary: 'Sensitive actions like networking and wallpaper changes check MashOS permissions first. Lifecycle hooks let your app remember state across restarts.',
    tips: [
      'Use request permission "network" before sending web requests.',
      'Use sanitize text and validate input for clean user forms.',
      'Use save app state inside on app pause or on app close.'
    ],
    code: `set app name "Safe App"
set app version "1.0.0"
define app permissions "files, storage"

create window "Safe App"
set window size 460 320
set padding 20
set visits = 0

on app start
  restore app state
  increase visits
end

on app close
  save app state
end

add heading "Welcome Back"
add metric "Total Visits" "{visits}"
access sandbox into sandboxPath
add text "Sandbox: {sandboxPath}"`
  }
];

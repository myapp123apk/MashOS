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
  { category: 'Window Management', label: 'Compact Utility Window', syntax: 'create window "Tool"', code: 'create window "Quick Tool"\nset window size 360 280\nset padding 16\ncenter window', description: 'Opens a snug, centered utility window for calculators or notes' },
  { category: 'Window Management', label: 'Wide Dashboard Window', syntax: 'create window "Dashboard"', code: 'create window "Dashboard"\nset window size 760 540\nset padding 20\nset gap 12', description: 'Sets up a roomy dashboard window with clean padding and spacing' },
  { category: 'Window Management', label: 'Translucent Dark Window', syntax: 'set window opacity 0.9', code: 'set window background #0b1120\nset window opacity 0.9', description: 'Gives your window a sleek translucent dark backdrop' },
  { category: 'Window Management', label: 'Fixed-Size Window', syntax: 'set window resizable false', code: 'set window size 400 300\nset window resizable false\ncenter window', description: 'Locks window dimensions so your layout always stays crisp' },
  { category: 'Window Management', label: 'Fullscreen Toggle Buttons', syntax: 'set window fullscreen true', code: 'start row\n  add button "Fullscreen" on click\n    set window fullscreen true\n  end\n  add button "Exit Fullscreen" on click\n    set window fullscreen false\n  end\nend row', description: 'Adds buttons to enter and exit fullscreen mode' },
  { category: 'Window Management', label: 'Update Title On Click', syntax: 'set window title "Done"', code: 'add button "Mark Ready" on click\n  set window title "My App — Ready"\n  toast "Window title updated"\nend', description: 'Changes the window title bar dynamically from a button' },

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
  { category: 'UI Elements', label: 'Live Metric Tile', syntax: 'add metric "Label" "{value}"', code: 'set score = 42\nadd metric "Score" "{score}" id scoreTile', description: 'Displays a highlighted stat that updates automatically' },
  { category: 'UI Elements', label: 'Divider Line', syntax: 'add divider', code: 'add text "Top section"\nadd divider\nadd text "Bottom section"', description: 'Separates sections with a clean horizontal rule' },
  { category: 'UI Elements', label: 'Card Container', syntax: 'add card "Title" ... end card', code: 'add card "Summary"\n  add text "Everything looks good."\n  add badge "Active"\nend card', description: 'Wraps related content inside a raised card panel' },
  { category: 'UI Elements', label: 'Quote Callout', syntax: 'add quote "Text"', code: 'add quote "Simplicity is the soul of efficiency."', description: 'Renders a styled blockquote callout' },
  { category: 'UI Elements', label: 'Code Preview Box', syntax: 'add code "snippet"', code: 'add code "notify \\"Hi\\" \\"Welcome!\\""', description: 'Shows monospaced code snippets inside your UI' },
  { category: 'UI Elements', label: 'Info / Warning Alert', syntax: 'add alert "Message" tone warning', code: 'add alert "Heads up: unsaved edits!" tone warning', description: 'Highlights status notes with info, success, or warning tone' },
  { category: 'UI Elements', label: 'Star Rating Control', syntax: 'add rating max 5 value 4 id stars', code: 'set stars = 4\nadd rating max 5 value 4 id stars\nadd text "Your rating: {stars} / 5"', description: 'Interactive 5-star rating bound to a variable' },
  { category: 'UI Elements', label: 'Number Stepper Counter', syntax: 'add counter value 1 id qty', code: 'set qty = 1\nadd counter value 1 id qty\nadd text "Quantity: {qty}"', description: 'Plus/minus stepper control for numbers' },
  { category: 'UI Elements', label: 'Live Clock & Date', syntax: 'add clock', code: 'add clock\nadd date', description: 'Adds a live ticking system clock and today’s date' },
  { category: 'UI Elements', label: 'Line Chart', syntax: 'add chart "Trend" ... type line', code: 'add chart "Daily Focus" values "20, 35, 30, 52, 48" labels "M, T, W, T, F" type line', description: 'Plots values over time as a smooth SVG line chart' },
  { category: 'UI Elements', label: 'Search Bar With Go Button', syntax: 'add search bar "Find..." id query', code: 'set query = ""\nstart row\n  add search bar "Search notes..." id query\n  add button "Search" on click\n    toast "Searching for {query}"\n  end\nend row', description: 'Pairs a search box with a quick action button' },
  { category: 'UI Elements', label: 'Login Form Card', syntax: 'add password input "PIN" id pass', code: 'add card "Sign In"\n  add input "Email or username" id user\n  add password input "Password" id pass\n  add button "Continue" on click\n    toast "Welcome, {user}!"\n  end\nend card', description: 'Starter sign-in card with username, password, and button' },
  { category: 'UI Elements', label: 'Save / Cancel Action Row', syntax: 'start row ... end row', code: 'start row\n  add button "Save" id saveBtn\n  set saveBtn bg #0284c7\n  on click\n    toast "Saved!"\n    sound success\n  end\n  add button "Cancel" id cancelBtn\n  set cancelBtn bg #334155\n  on click\n    close window\n  end\nend row', description: 'Classic footer row with styled Save and Cancel buttons' },
  { category: 'UI Elements', label: 'Profile Header Row', syntax: 'add avatar "Name"', code: 'start row\n  add avatar "Sam Lee"\n  start column\n    add subheading "Sam Lee"\n    add badge "Creator"\n  end column\nend row', description: 'Avatar beside name and role badge' },
  { category: 'UI Elements', label: 'Add Item To List Form', syntax: 'add item "{task}" to listId', code: 'set newItem = ""\nstart row\n  add input "New item..." id newItem\n  add button "Add" on click\n    if newItem != ""\n      add item "{newItem}" to todoList\n      clear newItem\n      sound click\n    end\n  end\nend row\nadd list items "First task, Second task" id todoList', description: 'Complete interactive input that appends new items to a list' },
  { category: 'UI Elements', label: 'Progress Tracker With Button', syntax: 'add progress {pct} max 100', code: 'set pct = 20\nadd progress {pct} max 100 id meter\nadd button "+20%" on click\n  add 20 to pct\n  if pct > 100\n    set pct = 100\n  end\n  sound click\nend', description: 'Interactive progress bar that increments up to 100%' },

  // 3. Layout
  { category: 'Layout', label: 'Row / Column / Grid', syntax: 'start row ... end row', code: 'start row\n  add button "Back"\n  add button "Next"\nend row\nstart grid 2\n  add metric "A" "1"\n  add metric "B" "2"\nend grid', description: 'Organizes elements horizontally, vertically, or in columns' },
  { category: 'Layout', label: 'Group Elements & Card', syntax: 'group elements ... end', code: 'group elements "Details"\n  add text "Grouped cleanly."\nend', description: 'Groups related UI elements in a container' },
  { category: 'Layout', label: 'Gap, Padding & Margin', syntax: 'set margin 12', code: 'set gap 12\nset padding 20\nset margin 8', description: 'Controls spacing around and between elements' },
  { category: 'Layout', label: 'Width, Height & Alignment', syntax: 'set width full', code: 'set width 300\nset height 120\nset alignment center', description: 'Controls sizing and alignment of elements' },
  { category: 'Layout', label: 'Center, Position & Order', syntax: 'center element hero', code: 'center element hero\nset element order hero 1\nset position hero relative', description: 'Centers, orders, and positions elements' },
  { category: 'Layout', label: 'Show, Hide, Remove & Visibility', syntax: 'hide element info', code: 'hide element info\nshow element info\nset element visibility info visible\nremove element tempBox', description: 'Controls element presence and visibility' },
  { category: 'Layout', label: 'Move Element', syntax: 'move element badge1 to card1', code: 'move element badge1 to card1', description: 'Reparents an element into another container' },
  { category: 'Layout', label: 'Two-Column Stat Grid', syntax: 'start grid 2 ... end grid', code: 'start grid 2\n  add metric "Open" "12"\n  add metric "Done" "38"\nend grid', description: 'Places two metric tiles evenly side by side' },
  { category: 'Layout', label: 'Three-Column KPI Grid', syntax: 'start grid 3 ... end grid', code: 'start grid 3\n  add metric "Users" "120"\n  add metric "Sales" "48"\n  add metric "Rating" "4.9"\nend grid', description: 'Creates a balanced three-column dashboard row' },
  { category: 'Layout', label: 'Vertical Column Stack', syntax: 'start column ... end column', code: 'start column\n  add heading "Step 1"\n  add text "Write clear MashScript."\n  add badge "Easy"\nend column', description: 'Stacks elements neatly top to bottom' },
  { category: 'Layout', label: 'Horizontal Button Bar', syntax: 'start row ... end row', code: 'start row\n  add button "Day"\n  add button "Week"\n  add button "Month"\nend row', description: 'Lines up toolbar or filter buttons on one row' },
  { category: 'Layout', label: 'Toggle Panel Visibility', syntax: 'hide element details', code: 'add card "More Info" id details\n  add text "Hidden and shown on demand."\nend card\nstart row\n  add button "Show" on click\n    show element details\n  end\n  add button "Hide" on click\n    hide element details\n  end\nend row', description: 'Shows and hides a card panel using buttons' },
  { category: 'Layout', label: 'Side-by-Side Cards', syntax: 'start grid 2 ... add card', code: 'start grid 2\n  add card "Left"\n    add text "First panel"\n  end card\n  add card "Right"\n    add text "Second panel"\n  end card\nend grid', description: 'Renders two matching cards side by side' },

  // 4. Styling
  { category: 'Styling', label: 'Color, Background & Gradient', syntax: 'set title gradient "linear-gradient(...)"', code: 'set color #f8fafc\nset background #1e293b\nset gradient "linear-gradient(90deg, #38bdf8, #a78bfa)"', description: 'Applies solid colors and gradients' },
  { category: 'Styling', label: 'Font, Size & Text Decoration', syntax: 'set font size 20', code: 'set font "monospace"\nset font size 20\nset bold true\nset italic false\nset underline true', description: 'Styles typography family, size, weight, and underline' },
  { category: 'Styling', label: 'Border, Radius & Shadow', syntax: 'set border radius 12', code: 'set border "1px solid #334155"\nset border color #38bdf8\nset border radius 12\nset shadow "0 8px 24px rgba(0,0,0,0.4)"', description: 'Adds clean borders, rounded corners, and depth shadows' },
  { category: 'Styling', label: 'Opacity, Blur, Transparency & Rotation', syntax: 'set rotation 5', code: 'set opacity 0.9\nset blur 4\nset transparency 0.1\nset rotation 5', description: 'Applies visual filter effects and transforms' },
  { category: 'Styling', label: 'Theme, Hover & Focus Effects', syntax: 'set theme dark', code: 'set theme dark\nset hover effect scale\nset focus effect glow', description: 'Sets theme preset and interactive hover/focus states' },
  { category: 'Styling', label: 'Element Size & Spacing', syntax: 'set element size btn 180 42', code: 'set element size btn 180 42\nset element spacing card1 14', description: 'Targets explicit size and inner spacing on any element' },
  { category: 'Styling', label: 'Primary Action Button', syntax: 'set btn bg #0284c7', code: 'add button "Publish" id pubBtn\nset pubBtn bg #0284c7\nset pubBtn color #ffffff', description: 'Styles a crisp sky-blue primary CTA button' },
  { category: 'Styling', label: 'Success Emerald Button', syntax: 'set btn bg #059669', code: 'add button "Complete" id okBtn\nset okBtn bg #059669\nset okBtn color #ffffff', description: 'Styles a positive confirmation button in emerald green' },
  { category: 'Styling', label: 'Danger Red Button', syntax: 'set btn bg #dc2626', code: 'add button "Delete" id delBtn\nset delBtn bg #dc2626\nset delBtn color #ffffff', description: 'Styles a destructive action button in crimson red' },
  { category: 'Styling', label: 'Gradient Heading Text', syntax: 'set heading gradient "..."', code: 'add heading "MashOS Studio" id heroTitle\nset heroTitle gradient "linear-gradient(90deg, #38bdf8, #34d399)"', description: 'Applies a colorful linear gradient to a title' },
  { category: 'Styling', label: 'Glass Surface Card', syntax: 'set card border ...', code: 'add card "Glass Panel" id glassBox\n  add text "Translucent layered surface"\nend card\nset glassBox bg #0f172a\nset glassBox border "1px solid #334155"\nset glassBox border radius 14', description: 'Styles a rounded, bordered dark glass card' },
  { category: 'Styling', label: 'Muted Caption Text', syntax: 'set note color #94a3b8', code: 'add text "Last updated just now" id caption\nset caption size 12\nset caption color #94a3b8', description: 'Formats helper captions in a softer smaller style' },
  { category: 'Styling', label: 'Theme Preset Switcher', syntax: 'set theme light', code: 'start row\n  add button "Dark" on click\n    set theme dark\n  end\n  add button "Light" on click\n    set theme light\n  end\nend row', description: 'Lets users switch your app theme preset live' },

  // 5. Variables & Data
  { category: 'Variables & Data', label: 'Typed Variables & Constants', syntax: 'set number score = 10', code: 'set number score = 10\nset text variable name = "Alex"\nset boolean ready = true\nset constant PI = 3.14159', description: 'Declares typed variables and read-only constants' },
  { category: 'Variables & Data', label: 'Lists & Objects', syntax: 'set list items = "a, b, c"', code: 'set list items = "apple, banana, cherry"\nset object user = "{\\"name\\":\\"Alex\\",\\"lvl\\":3}"', description: 'Stores arrays and structured JSON objects' },
  { category: 'Variables & Data', label: 'Change, Get, Check, Clear & Delete', syntax: 'change variable score to 25', code: 'change variable score to 25\nget variable score into copyScore\ncheck variable score into exists\nclear variable name\ndelete variable temp', description: 'Full variable lifecycle management' },
  { category: 'Variables & Data', label: 'Combine & Convert Values', syntax: 'combine text "Hi " name into msg', code: 'combine text "Hello " name into greeting\nconvert text "42" to number into num\nconvert number 42 to text into str', description: 'Joins text and converts between strings and numbers' },
  { category: 'Variables & Data', label: 'Quick Variable Setup', syntax: 'set score = 0', code: 'set score = 0\nset player = "Guest"\nset active = true', description: 'Simple starter variables for numbers, text, and booleans' },
  { category: 'Variables & Data', label: 'Combine First & Last Name', syntax: 'combine text first last into full', code: 'set first = "Ada"\nset last = "Lovelace"\ncombine text first " " last into fullName\nadd text "Hello, {fullName}!"', description: 'Joins two text variables into a single full name' },
  { category: 'Variables & Data', label: 'Convert Text To Number', syntax: 'convert text "25" to number into n', code: 'set rawAge = "25"\nconvert text rawAge to number into ageNum\nadd 1 to ageNum\nadd text "Next year: {ageNum}"', description: 'Safely turns numeric text into a real number for math' },
  { category: 'Variables & Data', label: 'Toggle Boolean Flag', syntax: 'set enabled = false', code: 'set enabled = false\nadd button "Toggle Flag" on click\n  if enabled == true\n    set enabled = false\n  else\n    set enabled = true\n  end\n  toast "Enabled: {enabled}"\nend', description: 'Flips a true/false flag every time a button is clicked' },
  { category: 'Variables & Data', label: 'Read-Only Constant', syntax: 'set constant MAX_ITEMS = 10', code: 'set constant MAX_ITEMS = 10\nadd text "Limit: {MAX_ITEMS} items"', description: 'Stores a fixed setting value that documents its purpose' },
  { category: 'Variables & Data', label: 'Display Variable Live', syntax: 'add text "{variable}"', code: 'set status = "Ready"\nadd text "Status: {status}"', description: 'Wraps any variable name in braces to render live updates' },

  // 6. Logic & Flow
  { category: 'Logic & Flow', label: 'If / Else If / Else', syntax: 'if x > 10 ... else if x > 5 ... else ... end', code: 'set score = 7\nif score >= 10\n  add text "High!"\nelse if score >= 5\n  add text "Good!"\nelse\n  add text "Keep going!"\nend', description: 'Multi-branch conditional logic' },
  { category: 'Logic & Flow', label: 'Repeat, Repeat While & For Each', syntax: 'for each item in list ... end', code: 'set n = 0\nrepeat while n < 3\n  increase n\n  add badge "Step {n}"\nend\nset list tags = "One, Two"\nfor each t in tags\n  add text "{t}"\nend', description: 'Bounded loops with break and continue support' },
  { category: 'Logic & Flow', label: 'Break & Continue', syntax: 'break / continue', code: 'repeat 5 times\n  if _index == 3\n    break\n  end\n  add badge "Loop {_index}"\nend', description: 'Controls loop iteration early' },
  { category: 'Logic & Flow', label: 'Functions, Call & Return', syntax: 'function greet(name) ... end', code: 'function addBonus(val)\n  return val + 10\nend\ncall function addBonus(5) into result\nadd text "Result: {result}"', description: 'Reusable functions with parameters and return values' },
  { category: 'Logic & Flow', label: 'Compare, Check & Calculate', syntax: 'calculate expression "2 + 3 * 4" into ans', code: 'compare values 10 and 5 into cmp\ncheck condition "10 > 5" into ok\ncalculate expression "2 + 3 * 4" into ans\nadd text "Answer: {ans}"', description: 'Evaluates comparisons, conditions, and expressions' },
  { category: 'Logic & Flow', label: 'Try / Catch & Handle Error', syntax: 'try ... catch err ... end', code: 'try\n  parse JSON "invalid" into obj\ncatch err\n  add alert "Caught: {err}" tone warning\nend', description: 'Gracefully catches runtime errors' },
  { category: 'Logic & Flow', label: 'Wait & Stop', syntax: 'wait 500 ms', code: 'wait 500 ms\nstop', description: 'Pauses or exits the current execution block' },
  { category: 'Logic & Flow', label: 'Simple If / Else Check', syntax: 'if count > 0 ... else ... end', code: 'set age = 18\nif age >= 18\n  add alert "Access granted" tone success\nelse\n  add alert "Must be 18+" tone warning\nend', description: 'Runs one block when true and another when false' },
  { category: 'Logic & Flow', label: 'Repeat Fixed Count', syntax: 'repeat 3 times ... end', code: 'repeat 3 times\n  add badge "Item {_index}"\nend', description: 'Generates repeated UI elements with the built-in loop index' },
  { category: 'Logic & Flow', label: 'Skip Iteration With Continue', syntax: 'continue', code: 'repeat 5 times\n  if _index == 3\n    continue\n  end\n  add badge "#{_index}"\nend', description: 'Skips just one pass of a loop without stopping the rest' },
  { category: 'Logic & Flow', label: 'Loop Over A List', syntax: 'for each item in list ... end', code: 'set list colors = "Sky, Emerald, Amber"\nfor each c in colors\n  add badge "{c}"\nend', description: 'Renders one element for every comma-separated item' },
  { category: 'Logic & Flow', label: 'Reusable Greeting Function', syntax: 'function greet(who) ... end', code: 'function greet(who)\n  notify "Greeting" "Hello, {who}!"\n  sound success\nend\nadd button "Say Hi" on click\n  call function greet("Friend")\nend', description: 'Defines a parameterized function you can call from any button' },
  { category: 'Logic & Flow', label: 'Calculate Expression', syntax: 'calculate expression "(10 + 5) * 2" into out', code: 'calculate expression "(10 + 5) * 2" into total\nadd text "Calculated: {total}"', description: 'Evaluates full arithmetic expressions cleanly into a variable' },
  { category: 'Logic & Flow', label: 'Compare Two Values', syntax: 'compare values a and b into result', code: 'set a = 12\nset b = 9\ncompare values a and b into result\nadd text "Comparison: {result}"', description: 'Compares two values and stores the comparison outcome' },

  // 7. Events
  { category: 'Events', label: 'Click, Double Click & Hover', syntax: 'on double click ... end', code: 'add button "Try Me" id demoBtn\non click\n  toast "Clicked!"\nend\non double click\n  toast "Double clicked!"\nend\non hover\n  log "Hovered!"\nend', description: 'Responds to mouse click, double-click, and hover' },
  { category: 'Events', label: 'Change, Input, Submit & Selection', syntax: 'on input ... end', code: 'add input "Type..." id box\non input\n  log "Typing: {box}"\nend\non submit\n  toast "Submitted {box}"\nend', description: 'Reacts to form typing, submission, and selection changes' },
  { category: 'Events', label: 'Focus, Blur & Keys', syntax: 'on key press ... end', code: 'add input "Press a key..." id keyBox\non focus\n  log "Focused"\nend\non blur\n  log "Blurred"\nend\non key press\n  log "Key pressed"\nend', description: 'Handles keyboard and focus events' },
  { category: 'Events', label: 'Drag, Drop & Scroll', syntax: 'on scroll ... end', code: 'add card "Scroll Box" id sc\n  add text "Drag or scroll here"\nend card\non drag\n  log "Dragging"\nend\non drop\n  log "Dropped"\nend\non scroll\n  log "Scrolled"\nend', description: 'Handles drag, drop, and scroll interactions' },
  { category: 'Events', label: 'Window Open, Close & Timer Events', syntax: 'on window open ... end', code: 'on window open\n  log "Window ready"\nend\non window close\n  log "Closing"\nend\non timer\n  log "Timer tick"\nend', description: 'Responds to window lifecycle and timer ticks' },
  { category: 'Events', label: 'Live Input Mirror', syntax: 'on input ... end', code: 'set typed = ""\nadd input "Type anything..." id typed\non input\n  set mirror text "Live: {typed}"\nend\nadd text "Live: " id mirror', description: 'Updates a text label immediately on every keystroke' },
  { category: 'Events', label: 'Form Submit Action', syntax: 'on submit ... end', code: 'set entry = ""\nadd input "Press Enter..." id entry\non submit\n  toast "Submitted: {entry}"\n  sound success\nend', description: 'Handles Enter key submission inside an input field' },
  { category: 'Events', label: 'Dropdown Selection Change', syntax: 'on selection change ... end', code: 'set mode = "Fast"\nadd dropdown "Fast, Balanced, Quiet" id mode\non selection change\n  toast "Mode set to {mode}"\nend', description: 'Reacts whenever the user chooses a new dropdown option' },
  { category: 'Events', label: 'Key Release Listener', syntax: 'on key release ... end', code: 'add input "Tap a key" id keyField\non key release\n  log "Key released in input"\nend', description: 'Runs code after a pressed key is released' },
  { category: 'Events', label: 'Click With Sound & Toast', syntax: 'on click ... toast ... sound ... end', code: 'add button "Ping" on click\n  toast "Pong!"\n  sound click\nend', description: 'Pairs crisp click audio feedback with a brief toast message' },
  { category: 'Events', label: 'Window Open Greeting', syntax: 'on window open ... end', code: 'on window open\n  notify "Welcome" "App window opened!"\n  sound open\nend', description: 'Runs automatically as soon as your window appears' },

  // 8. File System
  { category: 'File System', label: 'Save & Read File', syntax: 'save file "a.txt" "Hi"', code: 'save file "note.txt" "Hello MashOS"\nread file "note.txt" into text\nadd text "{text}"', description: 'Saves and reads sandboxed files inside Home/Documents/MashScript' },
  { category: 'File System', label: 'Rename, Copy, Move & Delete', syntax: 'copy file "a.txt" to "b.txt"', code: 'copy file "note.txt" to "backup.txt"\nrename file "backup.txt" to "old.txt"\nmove file "old.txt" to "Archive"\ndelete file "old.txt"', description: 'Manages files safely inside the MashScript sandbox' },
  { category: 'File System', label: 'Folders & Existence Check', syntax: 'create folder "Archive"', code: 'create folder "Archive"\ncheck file exists "note.txt" into found\nlist files into fileList\nlist folders into folderList', description: 'Creates folders, checks existence, and lists directory entries' },
  { category: 'File System', label: 'File Info, Size & Name', syntax: 'get file size "note.txt" into sz', code: 'get file information "note.txt" into info\nget file size "note.txt" into sz\nget file name "Archive/note.txt" into nm', description: 'Reads metadata for files inside the sandbox' },
  { category: 'File System', label: 'Export & Import File', syntax: 'export file "note.txt"', code: 'export file "note.txt"\nimport file into importedText', description: 'Downloads or imports plain text files via the browser' },
  { category: 'File System', label: 'Save Textbox To File', syntax: 'save file "memo.txt" "{memo}"', code: 'set memo = ""\nadd textarea "Write a note..." id memo\nadd button "Save Note" on click\n  save file "memo.txt" "{memo}"\n  toast "Saved memo.txt"\n  sound success\nend', description: 'Saves what the user typed into Documents/MashScript' },
  { category: 'File System', label: 'Read File Into Display', syntax: 'read file "memo.txt" into content', code: 'set content = ""\nadd button "Open Memo" on click\n  read file "memo.txt" into content\n  set out text "{content}"\nend\nadd text "Click Open Memo to load." id out', description: 'Reads a saved text file and displays it inside the window' },
  { category: 'File System', label: 'Check File Before Reading', syntax: 'check file exists "memo.txt" into ok', code: 'check file exists "memo.txt" into exists\nif exists == true\n  read file "memo.txt" into body\n  add text "{body}"\nelse\n  add text "No memo saved yet."\nend', description: 'Verifies a file exists before trying to load it' },
  { category: 'File System', label: 'Create Backup Copy', syntax: 'copy file "a.txt" to "b.txt"', code: 'add button "Backup Note" on click\n  copy file "memo.txt" to "memo-backup.txt"\n  toast "Backup created"\nend', description: 'Duplicates a sandbox file for safe keeping' },
  { category: 'File System', label: 'List Files In Sandbox', syntax: 'list files into files', code: 'list files into files\nadd text "Files: {files}"', description: 'Shows all files currently inside your MashScript folder' },
  { category: 'File System', label: 'Download File Export', syntax: 'export file "memo.txt"', code: 'add button "Download Copy" on click\n  export file "memo.txt"\nend', description: 'Triggers a browser download for a saved sandbox file' },

  // 9. System Integration
  { category: 'System Integration', label: 'Notify & Dialogs', syntax: 'show confirmation "Title" "Sure?" into ok', code: 'notify "MashOS" "Ready!"\nshow alert "Notice" "All set!"\nshow dialog "Name" "Enter your name:" into reply\nshow confirmation "Confirm" "Proceed?" into yes', description: 'Shows MashOS notifications, alerts, prompts, and confirmations' },
  { category: 'System Integration', label: 'Sound & Apps', syntax: 'open app "notes"', code: 'play sound success\nstop sound\nopen app "notes"\nopen settings\nopen notification center', description: 'Plays sounds and launches MashOS apps or system panels' },
  { category: 'System Integration', label: 'System Info, Theme & Battery', syntax: 'get system information into info', code: 'get system theme into sysTheme\nget screen size into screenSize\nget current time into nowTime\nget battery status into battery\nget system information into info\nget app information into appInfo', description: 'Queries live MashOS environment info' },
  { category: 'System Integration', label: 'Set Wallpaper (Permission)', syntax: 'set wallpaper "https://..."', code: 'request permission "wallpaper" into ok\nif ok == true\n  set wallpaper "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1600"\nend', description: 'Changes wallpaper safely after permission approval' },
  { category: 'System Integration', label: 'Quick Toast Alert', syntax: 'toast "Saved!"', code: 'add button "Show Toast" on click\n  toast "All set!"\nend', description: 'Pops up a short non-blocking feedback message' },
  { category: 'System Integration', label: 'Copy To Clipboard', syntax: 'copy "Text to copy"', code: 'set shareText = "Made with MashScript!"\nadd button "Copy Link" on click\n  copy "{shareText}"\n  toast "Copied to clipboard"\nend', description: 'Copies text or variables directly to the clipboard' },
  { category: 'System Integration', label: 'Confirm Before Action', syntax: 'show confirmation "Title" "Msg" into ok', code: 'add button "Reset All" on click\n  show confirmation "Reset" "Clear everything?" into ok\n  if ok == true\n    clear data\n    toast "Cleared!"\n  end\nend', description: 'Asks the user to confirm before running a risky action' },
  { category: 'System Integration', label: 'App Launcher Row', syntax: 'open app "files"', code: 'start row\n  add button "Notes" on click\n    open app "notes"\n  end\n  add button "Files" on click\n    open app "files"\n  end\n  add button "Settings" on click\n    open settings\n  end\nend row', description: 'Creates quick-launch buttons for MashOS system apps' },
  { category: 'System Integration', label: 'Battery Status Readout', syntax: 'get battery status into battery', code: 'get battery status into battery\nadd metric "Battery" "{battery}"', description: 'Reads and displays current device battery status' },
  { category: 'System Integration', label: 'Screen Size & Theme Card', syntax: 'get screen size into size', code: 'get screen size into screenSize\nget system theme into sysTheme\nadd card "System"\n  add text "Screen: {screenSize}"\n  add text "Theme: {sysTheme}"\nend card', description: 'Shows live screen resolution and active MashOS theme' },
  { category: 'System Integration', label: 'Desktop Notification', syntax: 'notify "Title" "Message"', code: 'notify "Reminder" "Take a quick stretch break!"', description: 'Sends a native notification to the MashOS Notification Center' },

  // 10. Timers & Stopwatch
  { category: 'Timers & Stopwatch', label: 'Every / After / Wait', syntax: 'every 1000 ms ... end', code: 'every 1000 ms\n  increase ticks\nend\nafter 2 seconds\n  toast "Done!"\nend', description: 'Runs repeating or delayed code blocks automatically' },
  { category: 'Timers & Stopwatch', label: 'Start / Pause / Resume / Stop Timer', syntax: 'pause timer', code: 'start timer\npause timer\nresume timer\nstop timer', description: 'Controls active session timers cleanly' },
  { category: 'Timers & Stopwatch', label: 'Stopwatch & Elapsed Time', syntax: 'get elapsed time into elapsed', code: 'start stopwatch\nget elapsed time into elapsed\nstop stopwatch\nget current time into clockStr', description: 'Measures elapsed milliseconds with a built-in stopwatch' },
  { category: 'Timers & Stopwatch', label: 'Live Second Counter', syntax: 'every 1000 ms ... end', code: 'set secs = 0\nadd metric "Seconds" "{secs}"\nevery 1000 ms\n  increase secs\nend', description: 'Ticks up once per second automatically' },
  { category: 'Timers & Stopwatch', label: 'Delayed Greeting', syntax: 'after 2 seconds ... end', code: 'after 2 seconds\n  toast "Loaded after 2 seconds!"\n  sound open\nend', description: 'Waits briefly before firing a one-time action' },
  { category: 'Timers & Stopwatch', label: 'Stopwatch Buttons', syntax: 'start stopwatch / stop stopwatch', code: 'set elapsed = 0\nadd metric "Elapsed (ms)" "{elapsed}"\nstart row\n  add button "Start" on click\n    start stopwatch\n  end\n  add button "Check" on click\n    get elapsed time into elapsed\n  end\n  add button "Stop" on click\n    stop stopwatch\n    get elapsed time into elapsed\n  end\nend row', description: 'Start, lap-check, and stop a live millisecond stopwatch' },
  { category: 'Timers & Stopwatch', label: 'Timer Pause & Resume Bar', syntax: 'pause timer / resume timer', code: 'start row\n  add button "Pause" on click\n    pause timer\n  end\n  add button "Resume" on click\n    resume timer\n  end\n  add button "Stop All" on click\n    stop timers\n  end\nend row', description: 'Adds handy pause, resume, and stop controls for timers' },
  { category: 'Timers & Stopwatch', label: 'Auto-Hide Alert Timer', syntax: 'after 3 seconds ... hide element', code: 'add alert "Saved successfully!" tone success id banner\nafter 3 seconds\n  hide element banner\nend', description: 'Displays a status banner and automatically hides it' },

  // 11. Mathematics
  { category: 'Mathematics', label: 'Basic Arithmetic', syntax: 'add 5 to x', code: 'set x = 10\nadd 5 to x\nsubtract 3 from x\nmultiply x by 2\ndivide x by 4\nmodulo x by 3', description: 'Plain-English add, subtract, multiply, divide, and modulo' },
  { category: 'Mathematics', label: 'Rounding & Absolute', syntax: 'round 3.6 into r', code: 'round 3.6 into r\nfloor 3.9 into f\nceiling 3.1 into c\nabsolute value -12 into a', description: 'Rounding helpers and absolute value' },
  { category: 'Mathematics', label: 'Random, Min & Max', syntax: 'random number 1 100 into roll', code: 'random number 1 100 into roll\nminimum 12 8 into lo\nmaximum 12 8 into hi', description: 'Generates random integers and bounds values' },
  { category: 'Mathematics', label: 'Percentage, Average, Sqrt & Power', syntax: 'calculate square root 81 into root', code: 'calculate percentage 25 of 200 into pct\ncalculate average of "10, 20, 30" into avg\ncalculate square root 81 into root\ncalculate power 2 8 into pwr', description: 'Higher-level math helpers for charts and calculators' },
  { category: 'Mathematics', label: 'Increase & Decrease Buttons', syntax: 'increase count / decrease count', code: 'set count = 0\nadd metric "Count" "{count}"\nstart row\n  add button "-1" on click\n    decrease count\n  end\n  add button "+1" on click\n    increase count\n  end\nend row', description: 'Quick +1 and -1 counter buttons' },
  { category: 'Mathematics', label: 'Random Dice Roller', syntax: 'random number 1 6 into dice', code: 'set dice = 1\nadd metric "Dice" "{dice}" id diceBox\nadd button "Roll" on click\n  random number 1 6 into dice\n  bounce element diceBox\n  sound click\nend', description: 'Generates a random number from 1 to 6 with bounce feedback' },
  { category: 'Mathematics', label: 'Calculate Percentage', syntax: 'calculate percentage 35 of 50 into pct', code: 'calculate percentage 35 of 50 into pct\nadd progress {pct} max 100\nadd text "Completion: {pct}%"', description: 'Turns part/whole values into a progress percentage' },
  { category: 'Mathematics', label: 'Average Of Scores', syntax: 'calculate average of "80, 90, 95" into avg', code: 'calculate average of "80, 90, 95" into avg\nadd metric "Average Score" "{avg}"', description: 'Computes the mean value from a list of numbers' },
  { category: 'Mathematics', label: 'Power & Square Root', syntax: 'calculate power 2 10 into p', code: 'calculate power 2 10 into kb\ncalculate square root 144 into side\nadd text "2^10 = {kb} | sqrt(144) = {side}"', description: 'Quick exponent and square-root helpers' },
  { category: 'Mathematics', label: 'Min & Max Bounds', syntax: 'minimum a b into lo', code: 'set a = 14\nset b = 27\nminimum a b into lo\nmaximum a b into hi\nadd text "Low: {lo} | High: {hi}"', description: 'Finds the smaller and larger of two numbers' },

  // 12. Data Storage
  { category: 'Data Storage', label: 'Save, Load, Update, Delete & Clear Data', syntax: 'save data "key" "value"', code: 'save data "username" "Alex"\nload data "username" into user\nupdate data "username" "Sam"\ndelete data "temp"\nclear data', description: 'Persists key-value data locally per app' },
  { category: 'Data Storage', label: 'Collections CRUD & Query', syntax: 'add item "Task" to collection "todos"', code: 'create collection "todos"\nadd item "Buy milk" to collection "todos"\nfind item "milk" in collection "todos" into found\nfilter items "Buy" in collection "todos" into hits\nsort items in collection "todos" asc\ncount items in collection "todos" into total\nremove item "Buy milk" from collection "todos"', description: 'Full local JSON collection storage with sort, filter, and count' },
  { category: 'Data Storage', label: 'App Settings & Export/Import', syntax: 'store app settings "theme" "dark"', code: 'store app settings "theme" "dark"\nload app settings "theme" into myTheme\nexport data into backupJson\nimport data backupJson', description: 'Stores per-app preferences and exports JSON backups' },
  { category: 'Data Storage', label: 'JSON Parse & Create', syntax: 'parse JSON str into obj', code: 'create JSON "name=Alex,score=99" into jsonStr\nparse JSON jsonStr into obj\nadd text "{jsonStr}"', description: 'Builds and parses JSON safely' },
  { category: 'Data Storage', label: 'Remember User Name', syntax: 'save data "name" "{name}"', code: 'set name = ""\nadd input "Your name..." id name\nstart row\n  add button "Remember" on click\n    save data "name" "{name}"\n    toast "Saved!"\n  end\n  add button "Load" on click\n    load data "name" into name\n  end\nend row', description: 'Saves and recalls a setting across app sessions' },
  { category: 'Data Storage', label: 'Add & Count Collection Items', syntax: 'count items in collection "notes" into total', code: 'create collection "notes"\nadd item "Launch app" to collection "notes"\nadd item "Write guide" to collection "notes"\ncount items in collection "notes" into total\nadd metric "Saved Notes" "{total}"', description: 'Creates a collection, inserts items, and displays the count' },
  { category: 'Data Storage', label: 'Filter Collection Query', syntax: 'filter items "App" in collection "notes" into hits', code: 'create collection "notes"\nadd item "App design" to collection "notes"\nadd item "Grocery list" to collection "notes"\nfilter items "App" in collection "notes" into hits\nadd text "Matches: {hits}"', description: 'Searches saved collection items matching a keyword' },
  { category: 'Data Storage', label: 'Sort Collection Items', syntax: 'sort items in collection "tasks" asc', code: 'create collection "tasks"\nadd item "Zebra" to collection "tasks"\nadd item "Apple" to collection "tasks"\nsort items in collection "tasks" asc', description: 'Sorts stored collection items in ascending order' },
  { category: 'Data Storage', label: 'Save App Preference', syntax: 'store app settings "font" "large"', code: 'store app settings "font" "large"\nload app settings "font" into fontPref\nadd text "Font setting: {fontPref}"', description: 'Persists small app-level preference values cleanly' },
  { category: 'Data Storage', label: 'Export Data Snapshot', syntax: 'export data into backup', code: 'add button "Export Backup" on click\n  export data into backup\n  copy "{backup}"\n  toast "Backup JSON copied!"\nend', description: 'Exports stored app data as JSON and copies it' },

  // 13. Animations
  { category: 'Animations', label: 'Fade & Slide', syntax: 'fade in element hero', code: 'fade in element hero\nfade out element hero\nslide in element hero\nslide out element hero', description: 'Smooth Web Animations API fade and slide transitions' },
  { category: 'Animations', label: 'Scale, Rotate, Bounce & Shake', syntax: 'bounce element card1', code: 'scale element card1 1.05\nrotate element card1 360\nbounce element card1\nshake element card1', description: 'Playful feedback animations on any element id' },
  { category: 'Animations', label: 'Timing, Loading & Stop', syntax: 'set animation duration card1 500', code: 'set transition card1 "all 300ms ease"\nset animation duration card1 500\nset animation delay card1 100\nset loading animation card1 true\nstop animation card1', description: 'Fine-tune transition curves, timing, and loading pulse' },
  { category: 'Animations', label: 'Fade In On Click', syntax: 'fade in element panel', code: 'add card "Animated Card" id panel\n  add text "Watch me fade in!"\nend card\nadd button "Fade In" on click\n  fade in element panel\nend', description: 'Smoothly fades an element into view when clicked' },
  { category: 'Animations', label: 'Slide In Panel', syntax: 'slide in element panel', code: 'add card "Drawer" id drawer\n  add text "Slides smoothly into place."\nend card\nadd button "Slide In" on click\n  slide in element drawer\nend', description: 'Animates a panel sliding smoothly onto screen' },
  { category: 'Animations', label: 'Bounce Feedback', syntax: 'bounce element target', code: 'add metric "Likes" "99" id likes\nadd button "Bounce" on click\n  bounce element likes\n  sound click\nend', description: 'Adds a playful pop bounce when updating a metric' },
  { category: 'Animations', label: 'Shake Error Input', syntax: 'shake element field', code: 'add input "Required field..." id field\nadd button "Validate" on click\n  if field == ""\n    shake element field\n    toast "Please enter a value"\n  end\nend', description: 'Shakes an empty field to draw attention cleanly' },
  { category: 'Animations', label: 'Loading Pulse Toggle', syntax: 'set loading animation box true', code: 'add card "Sync Status" id syncCard\n  add text "Connecting..."\nend card\nstart row\n  add button "Start Pulse" on click\n    set loading animation syncCard true\n  end\n  add button "Stop" on click\n    set loading animation syncCard false\n  end\nend row', description: 'Pulses a card while background work is happening' },
  { category: 'Animations', label: 'Rotate & Scale Accent', syntax: 'scale element box 1.1', code: 'add badge "Star" id starBadge\nstart row\n  add button "Spin" on click\n    rotate element starBadge 360\n  end\n  add button "Pop" on click\n    scale element starBadge 1.15\n  end\nend row', description: 'Spins or scales any element with smooth GPU motion' },

  // 14. Audio & Media
  { category: 'Audio & Media', label: 'Audio Controls', syntax: 'play audio track', code: 'play audio track\npause audio track\nresume audio track\nstop audio track\nset volume track 80', description: 'Controls embedded or URL audio playback' },
  { category: 'Audio & Media', label: 'Video & Sound Effects', syntax: 'play sound effect success', code: 'play sound effect success\nplay video clip\npause video clip\nstop video clip\nset playback speed clip 1.5\nget media duration clip into dur', description: 'Controls video elements, speed, duration, and OS SFX' },
  { category: 'Audio & Media', label: 'Click Sound Effect', syntax: 'sound click', code: 'add button "Tap Me" on click\n  sound click\nend', description: 'Plays the crisp built-in MashOS click sound' },
  { category: 'Audio & Media', label: 'Soundboard Row', syntax: 'play sound effect open', code: 'start row\n  add button "Open" on click\n    play sound effect open\n  end\n  add button "Success" on click\n    play sound effect success\n  end\n  add button "Close" on click\n    play sound effect close\n  end\nend row', description: 'Quick buttons testing built-in MashOS system sounds' },
  { category: 'Audio & Media', label: 'Audio Player With Controls', syntax: 'add audio "url" id song', code: 'add audio "https://example.com/music.mp3" id song\nstart row\n  add button "Play" on click\n    play audio song\n  end\n  add button "Pause" on click\n    pause audio song\n  end\n  add button "Stop" on click\n    stop audio song\n  end\nend row', description: 'Embeds an audio track with play, pause, and stop buttons' },
  { category: 'Audio & Media', label: 'Volume Slider Binding', syntax: 'set volume song 75', code: 'add slider min 0 max 100 value 75 label "Volume" id vol\nadd button "Apply Volume" on click\n  set volume song {vol}\n  toast "Volume set to {vol}%"\nend', description: 'Sets audio playback volume from a slider control' },
  { category: 'Audio & Media', label: 'Video Playback Speed', syntax: 'set playback speed clip 1.5', code: 'start row\n  add button "1x" on click\n    set playback speed clip 1\n  end\n  add button "1.5x" on click\n    set playback speed clip 1.5\n  end\n  add button "2x" on click\n    set playback speed clip 2\n  end\nend row', description: 'Switches video playback speed between normal and fast' },
  { category: 'Audio & Media', label: 'Change Media Source', syntax: 'set media source clip "url"', code: 'add button "Load Track 2" on click\n  set media source song "https://example.com/track2.mp3"\n  play audio song\nend', description: 'Swaps the active audio or video URL dynamically' },

  // 15. Developer Tools
  { category: 'Developer Tools', label: 'Log, Debug, Print & Console', syntax: 'debug "State"', code: 'log "Started"\ndebug "Checking count: {count}"\nprint "Output ready"\nshow warning "Low space"\nshow error "Failed"\nclear console\ninspect variable count', description: 'Outputs structured messages to the runtime console' },
  { category: 'Developer Tools', label: 'App Metadata & Validation', syntax: 'set app name "My Tool"', code: 'set app name "My Tool"\nset app version "1.2.0"\nset app author "Creator"\nset app icon "rocket"\nset app description "Helpful utility"\nget app version into ver\nvalidate app into report', description: 'Defines metadata and validates your script' },
  { category: 'Developer Tools', label: 'Modules & Reusable Components', syntax: 'define component cardBox ... end', code: 'define component badgeRow\n  add badge "Reusable"\nend\nuse component badgeRow\nexport module "helpers"\nimport module "helpers"', description: 'Organizes repeated UI and in-sandbox modules' },
  { category: 'Developer Tools', label: 'App Header Manifest', syntax: 'set app name "My App"', code: 'set app name "My App"\nset app version "1.0.0"\nset app author "Your Name"\nset app description "Built with MashScript"', description: 'Standard metadata block placed at the top of .msh apps' },
  { category: 'Developer Tools', label: 'Add Code Comment', syntax: '# Note for humans', code: '# Explain why this section exists\nadd text "Comments do not affect runtime."', description: 'Leaves helpful notes for yourself and other builders' },
  { category: 'Developer Tools', label: 'Debug Live Variable', syntax: 'inspect variable count', code: 'set count = 5\ndebug "Current count is {count}"\ninspect variable count', description: 'Prints a variable’s value and type to the console' },
  { category: 'Developer Tools', label: 'Validate Script Button', syntax: 'validate app into report', code: 'add button "Check App" on click\n  validate app into report\n  toast "Validation complete"\n  log "{report}"\nend', description: 'Runs MashScript validation and logs the report' },
  { category: 'Developer Tools', label: 'Reusable Component Block', syntax: 'define component headerBar ... end', code: 'define component headerBar\n  add badge "MashOS"\n  add divider\nend\nuse component headerBar\nuse component headerBar', description: 'Defines a UI snippet once and stamps it wherever needed' },
  { category: 'Developer Tools', label: 'Clear Console & Log', syntax: 'clear console', code: 'add button "Clear Logs" on click\n  clear console\n  log "Console cleared"\nend', description: 'Wipes old debug messages before logging fresh output' },

  // 16. Networking
  { category: 'Networking', label: 'GET / POST / Fetch Requests', syntax: 'get request "https://..." into res', code: 'set request timeout 5000\ncheck connection status into online\nget request "https://api.github.com" into res\nparse response res into data', description: 'Permission-controlled HTTP requests with timeout handling' },
  { category: 'Networking', label: 'Check Connection Status', syntax: 'check connection status into online', code: 'check connection status into online\nadd badge "Online: {online}"', description: 'Checks whether the browser currently has internet access' },
  { category: 'Networking', label: 'Fetch Data Helper', syntax: 'fetch data "https://..." into res', code: 'request permission "network" into ok\nif ok == true\n  fetch data "https://api.github.com/zen" into quote\n  add text "{quote}"\nend', description: 'Fetches remote data after asking for network permission' },
  { category: 'Networking', label: 'POST JSON Request', syntax: 'post request "url" body "..." into res', code: 'request permission "network" into ok\nif ok == true\n  post request "https://httpbin.org/post" body "hello=mashos" into res\n  parse response res into data\n  log "{data}"\nend', description: 'Sends a POST request with a body payload' },
  { category: 'Networking', label: 'Set Request Timeout', syntax: 'set request timeout 4000', code: 'set request timeout 4000\nget request "https://api.github.com" into res', description: 'Caps how long network requests wait before timing out' },
  { category: 'Networking', label: 'Safe Network Try / Catch', syntax: 'try ... fetch data ... catch err ... end', code: 'try\n  fetch data "https://api.github.com/zen" into res\n  add text "{res}"\ncatch err\n  add alert "Network error: {err}" tone warning\nend', description: 'Handles offline or failed API calls gracefully' },
  { category: 'Networking', label: 'Parse API Response', syntax: 'parse response res into data', code: 'get request "https://api.github.com" into res\nparse response res into parsed\nlog "{parsed}"', description: 'Parses a raw response string into usable structured data' },

  // 17. Security & Permissions
  { category: 'Security & Permissions', label: 'Permissions Management', syntax: 'request permission "network" into ok', code: 'define app permissions "files, network"\nrequest permission "network" into allowed\ncheck permission "network" into hasNet\nrevoke permission "wallpaper"', description: 'Explicitly declares, requests, checks, and revokes permissions' },
  { category: 'Security & Permissions', label: 'Validate, Sanitize & Identity', syntax: 'sanitize text rawInput into clean', code: 'validate input email email rule into isValid\nsanitize text userNote into safeNote\ncheck app identity into identity\naccess sandbox into sandboxPath', description: 'Protects inputs and inspects sandbox identity' },
  { category: 'Security & Permissions', label: 'Request Network Permission', syntax: 'request permission "network" into ok', code: 'request permission "network" into allowed\nif allowed == true\n  add alert "Network enabled" tone success\nelse\n  add alert "Permission denied" tone warning\nend', description: 'Asks the user before making external HTTP requests' },
  { category: 'Security & Permissions', label: 'Check Permission Status', syntax: 'check permission "wallpaper" into hasPerm', code: 'check permission "wallpaper" into hasPerm\nadd text "Wallpaper permission: {hasPerm}"', description: 'Inspects whether a permission has already been granted' },
  { category: 'Security & Permissions', label: 'Sanitize User Input', syntax: 'sanitize text raw into clean', code: 'set raw = ""\nadd input "Paste text..." id raw\nadd button "Clean Text" on click\n  sanitize text raw into clean\n  toast "Cleaned safely!"\n  log "{clean}"\nend', description: 'Strips unsafe characters from user-submitted strings' },
  { category: 'Security & Permissions', label: 'Validate Email Field', syntax: 'validate input addr email rule into ok', code: 'set addr = ""\nadd input "you@example.com" id addr\nadd button "Verify" on click\n  validate input addr email rule into ok\n  if ok == true\n    toast "Valid email!"\n  else\n    toast "Please enter a valid email"\n  end\nend', description: 'Checks an email input against the built-in email rule' },
  { category: 'Security & Permissions', label: 'Inspect Sandbox Path', syntax: 'access sandbox into path', code: 'access sandbox into sandboxPath\ncheck app identity into identity\nadd text "Sandbox: {sandboxPath}"\nadd text "Identity: {identity}"', description: 'Displays your app’s isolated folder path and identity' },
  { category: 'Security & Permissions', label: 'Revoke Permission Button', syntax: 'revoke permission "network"', code: 'add button "Revoke Network" on click\n  revoke permission "network"\n  toast "Network access revoked"\nend', description: 'Lets users revoke an optional permission at any time' },

  // 18. App Lifecycle
  { category: 'App Lifecycle', label: 'App Lifecycle Hooks', syntax: 'on app start ... end', code: 'on app start\n  restore app state\nend\non app pause\n  save app state\nend\non app resume\n  log "Resumed"\nend\non app focus\n  log "Focused"\nend\non app background\n  save app state\nend\non app close\n  save app state\nend', description: 'Hooks into MashOS app launch, pause, resume, focus, and close' },
  { category: 'App Lifecycle', label: 'Save / Restore State & Restart', syntax: 'save app state', code: 'save app state\nrestore app state\nrestart app', description: 'Persists all variables across restarts and reloads cleanly' },
  { category: 'App Lifecycle', label: 'Auto-Restore On Launch', syntax: 'on app start ... restore app state ... end', code: 'on app start\n  restore app state\n  log "Previous session restored"\nend', description: 'Automatically brings back saved variables on startup' },
  { category: 'App Lifecycle', label: 'Auto-Save On Close', syntax: 'on app close ... save app state ... end', code: 'on app close\n  save app state\nend', description: 'Saves current app state cleanly right before closing' },
  { category: 'App Lifecycle', label: 'Save On Background', syntax: 'on app background ... save app state ... end', code: 'on app background\n  save app state\n  log "Saved while minimized"\nend', description: 'Protects unsaved progress whenever the app loses focus' },
  { category: 'App Lifecycle', label: 'Restart App Button', syntax: 'restart app', code: 'add button "Restart App" on click\n  save app state\n  restart app\nend', description: 'Saves progress and cleanly restarts the running app' },
  { category: 'App Lifecycle', label: 'Visit Counter Lifecycle', syntax: 'on app start ... increase visits ... end', code: 'set visits = 0\non app start\n  restore app state\n  increase visits\nend\non app close\n  save app state\nend\nadd metric "Visits" "{visits}"', description: 'Counts how many times the user has opened your app' }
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

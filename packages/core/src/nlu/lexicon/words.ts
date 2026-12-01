/**
 * General vocabulary for spelling correction: common English words plus general programming and
 * application-domain words, roughly most-common first. Authored from general knowledge, not
 * derived from the evaluation datasets. Only base forms are needed: inflections are recognized by
 * the lemmatizer. Words not in any dictionary are corrected only when a close candidate exists.
 */
const ENGLISH = `
the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an
will my one all would there their what so up out if about who get which go me when make can like time no just him know
take people into year your good some could them see other than then now look only come its over think also back after use
two how our work first well way even new want because any these give day most us is are was were been has had did done
very much more many such own same few each every both either neither another other something anything nothing everything
someone anyone everyone somewhere anywhere everywhere here there where why how what when which whose whom whether while
until unless since though although before after during above below between under over through across against among
around behind beside beyond inside outside within without upon onto into toward towards about again already always never
sometimes often usually still yet once twice almost enough quite rather really very too also only just even maybe
perhaps probably please thanks thank sorry hello hi hey yes no okay ok sure right wrong true false real actual
long short big small large little high low old young early late next last first second third final whole entire half
full empty open closed easy hard simple complex quick slow fast faster slower better best worse worst great nice bad
clean dirty clear main major minor extra additional current previous recent certain different similar same separate
single double multiple several various common general specific special particular important necessary possible impossible
available unavailable valid invalid able unable likely unlikely free safe unsafe secure private public local global
static dynamic generic custom default basic advanced proper correct incorrect exact strict loose broken working
fine sure ready done finished complete incomplete missing present absent active inactive enabled disabled visible hidden
thing things stuff part parts piece pieces place places point points case cases fact way ways kind kinds sort type types
number numbers amount count total sum average group groups set sets list lists order orders line lines word words name
names letter letters character characters text texts string strings value values result results answer answers question
questions problem problems issue issues error errors bug bugs mistake mistakes warning warnings message messages note notes
idea ideas reason reasons example examples option options choice choices change changes difference
person people man woman child children friend friends team teams company boss user users customer customers client clients
member members owner owners player players admin admins guest guests
day days week weeks month months year years hour hours minute minutes second seconds moment time times date dates today
tomorrow yesterday tonight morning afternoon evening night week weekend
world country city home house room table door window car road water food money price prices cost costs pay
work job jobs task tasks project projects plan plans goal goals step steps process system systems service services
start end beginning middle top bottom left right side front back center edge inside outside
make makes made making create creates created creating build builds built building write writes wrote written writing
add adds added adding remove removes removed removing delete deletes deleted deleting update updates updated updating
change changes changed changing modify modified edit edited move moves moved moving copy copies copied paste replace
replaced rename renamed renaming find finds found finding search searched look looked looking see saw seen show shows
showed shown list listed get gets got getting set sets setting put puts give gives gave given take takes took taken
keep keeps kept hold holds held let lets turn turns turned run runs ran running walk call calls called calling
need needs needed want wants wanted like likes liked try tries tried trying help helps helped helping
know knows knew known think thought understand understood mean means meant explain explains explained describe described
tell tells told ask asks asked answer answered say says said speak talk read reads reading
check checks checked checking test tests tested testing fix fixes fixed fixing repair repaired correct corrected
solve solved resolve resolved handle handles handled handling manage manages managed managing control controls controlled
use uses used using reuse work works worked improve improved improving optimize optimized optimise reduce reduced increase
increased decrease decreased grow grew start starts started starting stop stops stopped begin began finish finished end ends
ended open opens opened close closes closed load loads loaded loading save saves saved saving store stores stored storing
send sends sent receive receives received fetch fetched return returns returned returning print prints printed log logs
logged display displays displayed hide hides hidden toggle toggles enable enables disable disables
connect connects connected disconnect register registered unregister subscribe unsubscribe listen listens listener
trigger triggers triggered fire fires fired emit emits emitted dispatch notify notified
track tracks tracked follow follows followed reset resets clear clears cleared refresh restore restored
convert converts converted calculate calculates calculated compute computes computed count counts counted measure
sort sorts sorted filter filters filtered merge merges merged split splits join joins joined combine combined
shuffle shuffles reverse reversed round rounded parse parses parsed format formats formatted validate validates validated
generate generates generated implement implements implemented define defines defined declare declares declared
initialize initialise init setup configure configured install installed deploy deployed publish released
wait waits waited sleep retry retries retried repeat repeated skip skipped ignore ignored allow allows allowed deny
block blocked limit limits limited throttle throttled debounce memoize cache cached clone cloned compare compared
match matches matched contain contains contained include includes included exclude exists exist
insert inserted push pushed pop popped peek enqueue dequeue append prepend shift unshift slice splice
flatten flattened chunk chunks group grouped unique duplicate duplicates truncate truncated capitalize capitalized
multiply multiplied divide divided subtract add increment decrement transpose invert inverted
encode encoded decode decoded encrypt encrypted decrypt decrypted hash hashed sign signed verify verified
upload uploaded download downloaded import imported export exported
spawn spawns spawned respawn destroy destroyed kill killed attack attacks attacked heal heals healed jump jumps jumped
dash dashes shoot shoots shot hit hits flee flees run walk climb swim fly fall falls drop drops dropped pick picked
collect collected craft crafted fish fishing trade equip equipped unlock unlocked complete completed achieve achieved
win wins won lose loses lost play plays played pause paused resume resumed quit
function functions method methods class classes object objects instance instances interface interfaces type types
variable variables constant constants property properties field fields attribute attributes member members parameter
parameters argument arguments return value values key keys index indexes item items element elements entry entries
array arrays list lists map maps dictionary set sets tuple tuples queue queues stack stacks tree trees graph graphs node
nodes edge edges heap buffer buffers stream streams pipe pipes channel channels event events callback callbacks promise
promises async await sync thread threads worker workers task tasks job jobs timer timers interval timeout timeouts
loop loops iteration recursion condition conditions branch branches statement statements expression expressions block
scope closure module modules package packages library libraries framework frameworks dependency dependencies plugin plugins
file files folder folders directory directories path paths extension extensions source sources code codes script scripts
program programs application applications app apps project projects repository repo commit commits branch merge
version versions release build builds compile compiled compiler compilation runtime debug debugger breakpoint
test tests suite suites spec specs coverage assertion assertions mock mocks stub stubs fixture fixtures benchmark
error errors exception exceptions crash crashes failure failures warning warnings diagnostic diagnostics stack trace
log logs logger logging message messages output input inputs console terminal command commands shell
database databases query queries table tables row rows column columns record records schema schemas model models
migration migrations index transaction transactions connection connections pool
server servers client clients request requests response responses route routes router endpoint endpoints api apis
http https url urls header headers body cookie cookies session sessions token tokens auth authentication authorization
login logout signup password passwords email emails account accounts profile profiles permission permissions role roles
user users admin admins customer customers order orders product products cart carts checkout payment payments invoice
invoices price prices discount shipping address addresses phone number numbers notification notifications
page pages view views screen screens window windows menu menus button buttons form forms field input label labels
dialog dialogs modal popup panel panels sidebar toolbar tab tabs layout style styles theme themes color colors font
image images icon icons picture video videos audio sound sounds music volume
component components widget widgets template templates render renders rendered rendering draw drawing frame frames
animation animations sprite sprites texture textures shader camera cameras scene scenes level levels map maps world
tile tiles grid grids position positions vector vectors matrix matrices point rotation scale size width height depth
physics gravity velocity speed acceleration force collision collisions collider body bodies particle particles
game games player players enemy enemies boss bosses npc character characters hero monster monsters weapon weapons
armor shield sword bow arrow arrows bullet bullets projectile projectiles item items inventory inventories quest quests
mission missions achievement achievements reward rewards coin coins gold gem gems health mana stamina energy damage
score scores highscore leaderboard leaderboards lives life death respawn checkpoint progress save saves
skill skills ability abilities cooldown cooldowns combo combos spell spells magic crafting recipe recipes
weather rain snow day night cycle season shop store merchant trade wallet balance bank currency
pathfinding path pathfinder navigation ai behavior behaviour state states machine
config configuration configurations setting settings option options preference preferences environment environments
feature features mechanic mechanics mechanism support functionality system systems logic manager managers handler handlers
controller controllers service services repository repositories factory factories adapter adapters provider providers
helper helpers utility utilities util utils tool tools wrapper wrappers builder builders parser parsers formatter
validator validators serializer serializers emitter emitters listener listeners observer observers
cache caches memory performance speed efficiency latency throughput bottleneck lag
celsius fahrenheit temperature distance palindrome timestamp milliseconds millisecond random randomly id ids uuid
per via cannot could should would might must shall rate rates ratio percent percentage stats statistics stat
book books sea ocean sky sun moon star stars tree trees river mountain mountains lake island beach
off on onto upon worth value cheap expensive rich poor
grounded ground floor wall walls roof stairs bridge tower castle cave forest desert town village
hp xp mp fps ui ux api sdk cli gui ide os cpu gpu ram ssd db sql io
city tokyo paris london york berlin
able about above accept across act action actions activity add address adult affect afraid after age ago agree
air alarm alone along already alright among angry animal animals announce annual anybody apart appear apply approach
area areas arm arms army art article artist assume attempt attention aunt author avoid away awesome baby bag ball
band base bear beat beautiful became become bed beer behind believe bell belong benefit bird birds birth bit bite
black blank blind blood blow blue board boat bone born borrow bought box boy brain bread break breakfast bright bring
brother brown budget burn business busy buy cake camera camp capital captain card care career carry cat catch
caught cause celebrate cell chair chance chapter charge cheese chicken chief choose chose church circle claim clock
cloud club coach coat coffee cold collect college colour come comfortable community compare concern consider continue
cook cool corner cost cotton couple course court cover crazy cream crime cross crowd cry culture cup cut dad dance
danger dark daughter dead deal dear decide decision deep degree design desk detail develop die dinner direction
dirt discuss disease doctor dog dollar dollars draw dream dress drink drive driver dry dust duty ear earth east eat
economy education effect effort egg eight eleven else employee energy engine enjoy enter equal escape especially
evening ever evidence exactly exam excellent except exciting exercise expect experience eye eyes face fail fair
fall family famous far farm father fear feel feeling feet fell felt fight figure fill film fire firm fish five flat
flight flower fly focus food foot football forget forgive form forward four fresh fruit fun funny future garden gas
gate gave girl glad glass god gone government grade grass gray green guess gun guy hair hand hands hang happen happy
hat hate head health hear heard heart heat heavy hell hide hill history hit hole holiday hope horse hospital hot hotel
however huge human hundred hungry hurt husband ice ill imagine increase indeed industry inform information interest
interesting invite iron island join joke journey judge juice jump kept kid kids kill kind king kiss kitchen knee knife
lady land language laugh law lay lead learn least leave led leg legs lend less lesson library lie light lip listen
live lived lives living lock lonely lose loud love lovely lunch machine magazine mail major marry market match matter
meal meat medicine meet meeting memory mention mile milk million mind minute miss mistake mix modern mom moment money
morning mother mouth movie mum murder music nation natural nature near nearly neck news newspaper nice nine nobody
noise none nor north nose notice nurse obviously ocean offer office officer oil ones opinion orange organize ought
outside page pain paint paper parent parents park party pass passed past patient peace pen pencil perfect period
phone photo physical piano pick picture pie pig pink pizza plane plant plastic plate pocket poem police poor popular
pound power practice prepare president pretty prevent prince print prison prize probably produce professor promise
proud provide pull pupil purple pursue quarter queen quiet race radio raise reach ready reason red relationship remain
remember rent reply report rest restaurant rice ride ring rise risk river rock role roll room rule sad sail salt
sand sat save scared school science sea season seat secret sell send sense serious seven several shake shape share
sharp sheep shine ship shirt shoe shoes shop shoot short shout sick sign silver sing singer sister sit six size skin
sky sleep smell smile smoke snake soft soldier son song soon sound soup south space speak spend sport spring square
staff stage stand star station stay steal stick stone stood story strange street strong student study stupid style
subject succeed success suddenly sugar suggest suit summer sun supper surprise sweet swim tall taste tax tea teach
teacher tear telephone television ten tennis term terrible thank theatre thick thin thirsty though thousand three
threw throw ticket tidy tie tiny tired title toilet tomato tongue tooth tour town toy traffic train travel trouble
truck trust truth try turn twelve twenty uncle university unless upset useful usual village visit voice wake war warm
wash watch wave weak wear weather wedding weight welcome west wet wheel white wide wife wild wind wine winter wish
woman wonder wonderful wood wool worry write yard yellow young zero zone
json xml csv html css yaml markdown regex pattern patterns
typescript javascript node npm react vue angular python java rust golang
currency formatting pagination localization translation
`;

/** Deduplicated general words, in first-occurrence order (rough frequency order). */
export const GENERAL_WORDS: readonly string[] = [...new Set(ENGLISH.split(/\s+/).filter(Boolean))];

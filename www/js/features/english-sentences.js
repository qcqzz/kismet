/* ============ 字卡传讯 · 英文打字短句库 ============ */
/* 格式：英文短句|中文翻译 交替排列，共 320 条，全部为常见中性日常短句；
   生成时先用随机字母匹配字典单词，再从中挑选包含该单词的短句连成一句，
   每句都有自然的中文翻译，避免单个单词过于生硬。 */
var ENGLISH_TYPING_SENTENCE_DATA =
  "Good morning, my friend|早上好，我的朋友|Good morning, sunshine|早上好，小太阳|Good afternoon, my dear|下午好，亲爱的|Good evening, my friend|晚上好，我的朋友|" +
  "Good night, sweet dreams|晚安，好梦|Good night, sleep well|晚安，睡个好觉|Hello, my dear friend|你好，我亲爱的朋友|Hey, it's so nice to see you|嘿，见到你真开心|" +
  "Long time no see, my friend|好久不见，我的朋友|Welcome back, my friend|欢迎回来，我的朋友|Good morning, did you sleep well|早上好，睡得好吗|Good night, see you tomorrow|晚安，明天见|" +
  "Have a nice day|祝你今天愉快|Have a wonderful day|祝你有美好的一天|Have a good weekend|周末愉快|Have a nice trip|旅途愉快|" +
  "Have a safe trip|一路平安|Happy birthday, my dear|生日快乐，亲爱的|Happy birthday to you|祝你生日快乐|Happy New Year, my friend|新年快乐，我的朋友|" +
  "Merry Christmas, my dear|圣诞快乐，亲爱的|Best wishes to you|向你送上最好的祝福|Good luck to you|祝你好运|Take care, my friend|保重，我的朋友|" +
  "See you soon|回头见|See you tomorrow|明天见|See you tonight|今晚见|See you later|待会儿见|" +
  "Nice to meet you|很高兴认识你|Nice to see you again|很高兴再次见到你|It's a beautiful day today|今天真是美好的一天|The weather is nice today|今天天气真好|" +
  "The weather is a little cold|天气有点冷|It's cold outside, keep warm|外面很冷，注意保暖|Put on a warm coat|穿上暖和的外套|Don't catch a cold|别感冒了|" +
  "Drink some warm water|喝点温水|Drink more warm water|多喝点温水|Have some hot tea|喝点热茶|Have a cup of warm milk|喝一杯温牛奶|" +
  "Remember to eat breakfast|记得吃早餐|Don't skip breakfast|别不吃早餐|Have a good breakfast|好好吃早餐|Time for lunch|该吃午饭了|" +
  "Don't forget lunch|别忘了吃午饭|Have a nice lunch|午餐要好好吃|Dinner is ready|晚饭准备好了|Let's have dinner together|我们一起吃晚饭吧|" +
  "Have some fruit|吃点水果|The soup is delicious|这汤很好喝|This cake is so delicious|这块蛋糕真好吃|I cooked dinner for you|我给你做了晚饭|" +
  "I made some cookies|我做了一些饼干|Let's bake a cake|我们烤个蛋糕吧|It smells so good|闻起来真香|I'm a little hungry|我有点饿了|" +
  "I'm so hungry now|我现在好饿|Are you hungry|你饿了吗|Have a snack|吃点零食吧|Eat something nice|吃点好吃的|" +
  "I'm a little tired today|我今天有点累|You look tired today|你今天看起来有点累|You must be tired|你一定累了吧|Take a good rest|好好休息一下|" +
  "Get some rest|休息一会儿吧|Rest early tonight|今晚早点休息|Go to bed early|早点上床睡觉|Don't stay up too late|别睡太晚|" +
  "Don't stay up all night|别熬夜|Sleep early and wake up early|早睡早起|Have a good sleep|睡个好觉|Sleep well tonight|今晚睡个好觉|" +
  "Sweet dreams, my dear|做个好梦，亲爱的|Did you sleep well last night|昨晚睡得好吗|Did you have a nice dream|做了个好梦吗|I had a strange dream|我做了一个奇怪的梦|" +
  "I dreamed of you last night|我昨晚梦到你了|Take a little nap|小睡一会儿吧|Close your eyes and rest|闭上眼睛休息吧|Let's take a break|我们休息一下吧|" +
  "I'm so happy today|我今天好开心|I feel happy right now|我现在觉得很开心|I'm a little sad today|我今天有点难过|Don't be sad, my friend|别难过，我的朋友|" +
  "I'm here with you|我陪着你|I'm always by your side|我一直都在你身边|You are not alone|你不是一个人|I miss you so much|我好想你|" +
  "I miss you a little|我有点想你|Did you miss me|你想我了吗|I'm so happy to see you|见到你真开心|Seeing you makes me smile|看到你我就想笑|" +
  "You always make me smile|你总能让我笑|You make me feel warm|你让我觉得很温暖|I feel so relaxed now|我现在好放松|I'm a little nervous|我有点紧张|" +
  "Don't be afraid|别害怕|Take it easy|放轻松|Everything will be fine|一切都会好起来的|Everything will be okay|一切都会没事的|" +
  "I believe in you|我相信你|You can do it|你可以做到的|You did a good job|你做得很棒|I'm so proud of you|我为你感到骄傲|" +
  "You are so brave|你真勇敢|You are amazing|你真了不起|You are the best|你是最棒的|Cheer up, my friend|振作起来，我的朋友|" +
  "Keep smiling|保持微笑|Don't be so hard on yourself|别对自己太苛刻|What are you doing now|你在做什么呢|What are you doing today|你今天在做什么|" +
  "Are you busy today|你今天忙吗|Are you free tonight|你今晚有空吗|Do you have time tomorrow|你明天有时间吗|What's your plan for today|你今天有什么安排|" +
  "How is your day going|今天过得怎么样|How was your day|今天过得如何|Are you having a good day|今天过得开心吗|I had a busy day|我今天很忙|" +
  "I had a long day|今天真是漫长的一天|It's time to go home|该回家了|I'm on my way home|我在回家的路上了|I'm home now|我到家了|" +
  "Did you get home safely|你安全到家了吗|Tell me when you get home|到家告诉我一声|I'm waiting for you|我在等你|I'll wait for you|我会等你|" +
  "I'm here for you|我就在这儿陪你|I'll stay with you|我会陪着你|Thank you for being here|谢谢你陪着我|Thank you for your care|谢谢你的关心|" +
  "Thank you for your help|谢谢你的帮助|You are so kind|你真好|You are so gentle|你真温柔|You are very thoughtful|你真贴心|" +
  "You are so sweet|你真贴心|It's so nice to have you here|有你在真好|I'm glad to have you|有你在真好|Let's talk for a while|我们聊会儿天吧|" +
  "Look at the beautiful sky|看这美丽的天空|The sky is so blue today|今天天空真蓝|The sun is shining brightly|阳光灿烂|The sunshine feels so warm|阳光晒得暖暖的|" +
  "I love the warm sunshine|我喜欢温暖的阳光|The moon is so bright tonight|今晚月亮真亮|The stars are so beautiful tonight|今晚星星真美|Look at the stars|看那些星星|" +
  "It's raining outside|外面在下雨|The rain sounds so nice|雨声真好听|Don't forget your umbrella|别忘了带伞|Take an umbrella with you|带把伞出门|" +
  "The rain has stopped|雨停了|The snow is falling|下雪了|The snow is so white|雪真白|Let's make a snowman|我们堆雪人吧|" +
  "The wind is a little strong|风有点大|The air is so fresh|空气真清新|The flowers are blooming|花儿开了|The flowers smell so sweet|花儿好香|" +
  "Look at the pretty flower|看这朵漂亮的花|The leaves are turning yellow|树叶变黄了|Spring is coming|春天要来了|Summer is here|夏天到了|" +
  "Autumn is so beautiful|秋天真美|Winter is so cold|冬天好冷|Let's watch the sunset together|我们一起看日落吧|The sunset is so beautiful|日落真美|" +
  "I want to see the sunrise with you|我想和你一起看日出|Let's go to the beach|我们去海边吧|The sea is so blue|大海真蓝|Let's go for a hike|我们去徒步吧|" +
  "Let's go to the park|我们去公园吧|Let's have a picnic|我们去野餐吧|Let's go camping this weekend|这周末我们去露营吧|Let's go for a jog|我们去慢跑吧|" +
  "Let's do some yoga|我们做瑜伽吧|Let's take a walk|我们散散步吧|It's a good day for a walk|今天适合散步|Let's enjoy the fresh air|享受一下新鲜空气吧|" +
  "I'm reading a good book|我在读一本好书|This book is so interesting|这本书真有趣|I'm listening to music|我在听音乐|This song is so beautiful|这首歌真好听|" +
  "Let's listen to some music|我们听点音乐吧|I want to learn the piano|我想学钢琴|I can play the guitar|我会弹吉他|Let's watch a movie tonight|今晚看电影吧|" +
  "What movie do you like|你喜欢什么电影|I took a nice photo today|我今天拍了张好看的照片|This picture is so beautiful|这张照片真美|Let's take a photo together|我们一起拍张照吧|" +
  "I'm writing a letter to you|我在给你写信|I have a little gift for you|我有个小礼物给你|I bought a gift for you|我给你买了礼物|This gift is for you|这个礼物送给你|" +
  "I'm drawing a picture for you|我在给你画一幅画|Let's play a game|我们玩个游戏吧|I'm learning something new|我在学新东西|I'm studying for a test|我在准备考试|" +
  "I'm busy with my work|我在忙工作|I finished my work today|我今天完成工作了|I'm going to the library|我要去图书馆|I'm going to the market|我要去市场|" +
  "I'm going to the cafe|我要去咖啡馆|Let's meet at the cafe|我们在咖啡馆见面吧|Let's have coffee together|我们一起喝咖啡吧|I'm having a cup of coffee|我在喝咖啡|" +
  "I'm having some tea|我在喝茶|I'm going to buy some flowers|我要去买点花|Let's go shopping|我们去逛街吧|Let's go to the museum|我们去博物馆吧|" +
  "Let's go to the zoo|我们去动物园吧|I want to travel around the world|我想环游世界|Let's plan a trip|我们计划一次旅行吧|I want to visit the sea|我想去看看大海|" +
  "I want to see the mountains|我想去看看山|Let's climb the mountain|我们去爬山吧|The mountain is so high|山好高啊|The forest is so quiet|森林真安静|" +
  "Look at that cute cat|看那只可爱的猫|The kitten is so cute|小猫真可爱|I want to pet the cat|我想摸摸那只猫|Do you like dogs|你喜欢狗吗|" +
  "The puppy is so lovely|小狗真可爱|The dog is so friendly|这只狗真友好|The bird is singing|小鸟在唱歌|Look at the little bird|看那只小鸟|" +
  "The butterfly is so pretty|蝴蝶真漂亮|I saw a cute rabbit|我看到一只可爱的兔子|The panda is so cute|熊猫真可爱|Let's watch the fish|我们看鱼吧|" +
  "I want to have a cat|我想养一只猫|I want to have a dog|我想养一只狗|The animals are so lovely|这些动物真可爱|The little rabbit is eating|小兔子在吃东西|" +
  "Let's have breakfast together|我们一起吃早餐吧|I made you some coffee|我给你泡了咖啡|The coffee smells so good|咖啡闻起来真香|This tea is really nice|这茶真不错|" +
  "Let's try this new cafe|我们试试这家新咖啡馆吧|I want to eat some cake|我想吃点蛋糕|Let's share this cake|我们一起分这块蛋糕吧|I want some ice cream|我想吃冰淇淋|" +
  "The chocolate is so sweet|巧克力真甜|I want a bowl of noodles|我想要一碗面|Let's have some noodles|我们吃点面条吧|Let's make a sandwich|我们做个三明治吧|" +
  "I want a glass of juice|我想要一杯果汁|Have an apple|吃个苹果吧|The watermelon is so sweet|西瓜真甜|Let's have hot pot|我们吃火锅吧|" +
  "The fish is really delicious|这鱼真好吃|Let's cook together tonight|今晚我们一起做饭吧|I want to try your cooking|我想尝尝你的手艺|I'm full now|我吃饱了|" +
  "Thank you so much|太感谢你了|Thanks a lot|非常感谢|You're welcome|不客气|Please don't worry|请别担心|" +
  "I'm sorry about that|对此我很抱歉|Please forgive me|请原谅我|It's okay, don't worry|没事的，别担心|No problem at all|完全没问题|" +
  "That's very kind of you|你人真好|Can I help you|需要我帮忙吗|Let me help you|我来帮你吧|What can I do for you|我能为你做什么|" +
  "I'm always here to help|我随时都愿意帮忙|It's my pleasure|这是我的荣幸|You are doing great|你做得很棒|Take your time|慢慢来，不着急|" +
  "Keep up the good work|继续加油|Stay strong and healthy|保持健康强壮|Stay happy every day|每天都要开心|Don't give up|别放弃|" +
  "Trust yourself|相信你自己|You deserve the best|你值得最好的|I wish you all the best|祝你一切顺利|I hope you have a great day|希望你今天过得开心|" +
  "I hope you feel better soon|希望你快点好起来|Get well soon|早日康复|Take good care of yourself|好好照顾自己|Be kind to yourself|对自己好一点|" +
  "Smile more every day|每天多笑笑|May your dreams come true|愿你的梦想成真|Good luck with your work|工作顺利|Good luck with your exam|考试顺利|" +
  "I hope everything goes well|希望你一切顺利|Tomorrow will be a better day|明天会更好|I like talking with you|我喜欢和你聊天|I enjoy every moment with you|我珍惜和你在一起的每一刻|" +
  "You are special to me|你对我来说很特别|You are very important to me|你对我很重要|You mean so much to me|你对我意义重大|I'm so lucky to have you|有你我真幸运|" +
  "You are my best friend|你是我最好的朋友|You are so understanding|你真善解人意|You are so patient|你真有耐心|You always know what to say|你总是知道该说什么|" +
  "I like your smile|我喜欢你的笑容|Your smile is so beautiful|你的笑容真美|You look great today|你今天看起来真好看|You are so charming today|你今天真迷人|" +
  "Don't be shy|别害羞|What's on your mind|你在想什么呢|Are you okay|你还好吗|You look a little sad|你看起来有点难过|" +
  "Tell me what happened|告诉我发生了什么|You can tell me anything|什么都可以跟我说|I'm listening|我在听|Take a deep breath|深呼吸|" +
  "Go and get some rest|去休息一下吧|Get some sleep early|早点睡吧|Don't worry about tomorrow|别担心明天的事|Today was a good day|今天真是美好的一天|" +
  "Let's make today a good day|让我们把今天过好|Every day with you is special|和你在一起的每天都特别|I want to make you smile|我想让你笑一笑|Let's stay together|我们一直在一起吧";

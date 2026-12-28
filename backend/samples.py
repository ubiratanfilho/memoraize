"""Optional starter material, shown in the learner's interface language."""

SAMPLES = [
    (
        "Machine Learning",
        "lilac",
        [
            (
                "O que é overfitting?",
                "É quando o modelo se ajusta demais aos dados de treino, inclusive ao ruído, e perde capacidade de generalizar para dados novos.",
            ),
            (
                "De 100 fraudes, um modelo encontrou 80 e gerou 200 alertas. Qual foi o recall? Qual é o denominador?",
                "80%. Dividimos as 80 fraudes detectadas pelo total de 100 fraudes reais.",
            ),
            (
                "Qual é a diferença entre precisão e recall?",
                "Precisão é a fração de positivos previstos que são verdadeiros. Recall é a fração de positivos reais que foram detectados.",
            ),
            (
                "Por que separar os dados de teste antes de treinar um modelo?",
                "Para estimar o desempenho em dados que o modelo e o processo de ajuste ainda não viram, evitando vazamento de informação.",
            ),
        ],
    ),
    (
        "Inglês",
        "peach",
        [
            ("Como se diz “faz sentido” em inglês?", "It makes sense."),
            ("O que significa “to put something off”?", "Adiar alguma coisa."),
            (
                "Complete com o passado de go. Yesterday I ___ to the park.",
                "Went. Yesterday I went to the park.",
            ),
            (
                "Como você diria “estou acostumado a trabalhar de casa” em inglês?",
                "I'm used to working from home.",
            ),
        ],
    ),
    (
        "Ciência da memória",
        "mint",
        [
            (
                "O que é prática de recuperação?",
                "Tentar lembrar uma informação sem consultar o material, como ao responder a uma pergunta de memória.",
            ),
            (
                "O que é repetição espaçada?",
                "É distribuir as revisões de um conteúdo ao longo do tempo em vez de concentrá-las em uma única sessão.",
            ),
            (
                "Quando devo usar Difícil em uma revisão com FSRS?",
                "Quando lembrei corretamente sem ajuda, mas precisei fazer bastante esforço. Se esqueci, escolho De novo.",
            ),
            (
                "O que representa a estabilidade de uma memória no FSRS?",
                "É o tempo estimado para a probabilidade de lembrança cair de 100% para 90% após uma revisão.",
            ),
        ],
    ),
]

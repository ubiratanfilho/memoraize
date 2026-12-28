"""Optional starter material for a new collection."""

SAMPLES = [
    (
        "Machine Learning",
        "lilac",
        [
            (
                "What is overfitting?",
                (
                    "A model learns patterns specific to its training data, including "
                    "noise, and performs poorly on new data."
                ),
            ),
            (
                (
                    "A model caught 80 of 100 actual fraud cases and raised 200 alerts. "
                    "What was its recall? Which total did you divide by?"
                ),
                (
                    "80%. Divide the 80 cases caught by all 100 actual cases. Dividing "
                    "by the 200 alerts gives 40% precision."
                ),
            ),
            (
                "How do precision and recall differ?",
                (
                    "Precision is the fraction of predicted positives that are correct. "
                    "Recall is the fraction of actual positives the model identifies."
                ),
            ),
            (
                "Why set aside test data before training a model?",
                (
                    "To measure performance on examples that played no part in training "
                    "or tuning the model."
                ),
            ),
        ],
    ),
    (
        "English",
        "peach",
        [
            (
                "Complete the phrase that means an idea is logical. It ___ sense.",
                "It makes sense.",
            ),
            ("What does it mean to put something off?", "To postpone it."),
            (
                "Fill in the past tense of “go”. Yesterday I ___ to the park.",
                "Went. Yesterday I went to the park.",
            ),
            (
                (
                    "Complete the sentence with the right form of “work”. "
                    "I’m used to ___ from home."
                ),
                "Working. I’m used to working from home.",
            ),
        ],
    ),
    (
        "Memory Science",
        "mint",
        [
            (
                "What is retrieval practice?",
                (
                    "Trying to recall information without looking it up, for example "
                    "by answering a question from memory."
                ),
            ),
            (
                "What is spaced repetition?",
                "Reviewing material over multiple sessions spaced apart in time.",
            ),
            (
                "When should I choose Hard during an FSRS review?",
                (
                    "Choose Hard if you got the answer right without help but it took "
                    "a lot of effort. If you forgot the answer, choose Again."
                ),
            ),
            (
                "What does memory stability represent in FSRS?",
                (
                    "The estimated time it takes for the probability of recall to drop "
                    "from 100% to 90% after a review."
                ),
            ),
        ],
    ),
]

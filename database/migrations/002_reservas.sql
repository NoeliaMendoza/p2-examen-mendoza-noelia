CREATE TABLE IF NOT EXISTS public.movie_reservation (
    movie_id bigint NOT NULL REFERENCES public.movie (id),
    user_sub text NOT NULL,
    reserved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (movie_id, user_sub)
);

CREATE INDEX IF NOT EXISTS movie_reservation_user_idx ON public.movie_reservation (user_sub, reserved_at DESC);

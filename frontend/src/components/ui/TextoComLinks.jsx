import { Fragment } from "react";
import { Link } from "react-router";

// Transforma caminhos do site (/rankings) e endereços (https://…) em links.
export default function TextoComLinks({ texto, aoNavegar }) {
  const partes = texto.split(/(https?:\/\/[^\s)]+|(?<![\w/])\/[a-z][\w\-/?=&.%#]*)/gi);

  return partes.map((parte, i) => {
    if (/^https?:\/\//i.test(parte)) {
      return (
        <a key={i} href={parte} target="_blank" rel="noopener noreferrer">
          {parte}
        </a>
      );
    }
    if (/^\/[a-z]/i.test(parte)) {
      const limpo = parte.replace(/[.,;:!?]+$/, "");
      const sobra = parte.slice(limpo.length);
      return (
        <Fragment key={i}>
          <Link to={limpo} onClick={aoNavegar}>
            {limpo}
          </Link>
          {sobra}
        </Fragment>
      );
    }
    return <Fragment key={i}>{parte}</Fragment>;
  });
}

